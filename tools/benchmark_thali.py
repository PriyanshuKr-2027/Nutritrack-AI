import os,sys,time,json,pathlib
os.environ.update(USE_TF='0',USE_FLAX='0',HF_HUB_OFFLINE='1')
import torch,numpy as np
from PIL import Image,ImageOps
from transformers import SamModel,SamProcessor,ViTForImageClassification,ViTImageProcessor
torch.set_num_threads(4)
torch.set_grad_enabled(False)
root=pathlib.Path(sys.argv[1])
out=pathlib.Path(sys.argv[2])
images=[ImageOps.exif_transpose(Image.open(f)).convert("RGB") for f in sys.argv[3:]]
def segment(image):
    w,h=image.size
    points=[[[x*w,y*h]] for y in np.linspace(.1,.9,6) for x in np.linspace(.1,.9,6)]
    inputs=proc(images=image,input_points=[points],return_tensors="pt")
    feat=sam.get_image_embeddings(inputs['pixel_values'])
    masks=[]
    for i in range(0,len(points),6):
        r=sam(image_embeddings=feat,input_points=inputs.input_points[:,i:i+6])
        for scores,variants in zip(r.iou_scores[0],r.pred_masks[0]):
            for j in scores.argsort(descending=True):
                if scores[j]<.72:continue
                m=variants[j].numpy()[:round(256*h/max(h,w)),:round(256*w/max(h,w))]>0
                if not .028<m.mean()<.55:continue
                masks.append((float(scores[j]),m))
                break
    keep=[];boxes=[]
    for score,m in sorted(masks,key=lambda v:-v[0]):
        if any((m&n).sum()/min(m.sum(),n.sum())>.68 for n in keep):continue
        y,x=np.where(m)
        box=[round(x.min()/m.shape[1]*w),round(y.min()/m.shape[0]*h),round((x.max()+1)/m.shape[1]*w),round((y.max()+1)/m.shape[0]*h)]
        if not (.1*w<np.mean(box[::2])<.90*w and .1*h<np.mean(box[1::2])<.90*h):continue
        boxes.append(box);keep.append(m)
        if len(boxes)>=8:break
    return boxes

if out.exists(): raise FileExistsError("Choose a new results file for each run")
else:
    sam=SamModel.from_pretrained(root/'nielsr',use_safetensors=True).eval()
    proc=SamProcessor.from_pretrained(root/'nielsr')
    data=[]
    for im in images:
        start=time.perf_counter()
        boxes=segment(im)
        data.append(dict(size=im.size,boxes=boxes,sam_seconds=round(time.perf_counter()-start,2)))
        print(data[-1],flush=True)
    out.write_text(json.dumps(data,indent=2))
    del sam

for repo in ['dima806','Sarthak003']:
    if not (root/repo/'preprocessor_config.json').exists():continue
    clf=ViTForImageClassification.from_pretrained(root/repo,use_safetensors=True).eval()
    prep=ViTImageProcessor.from_pretrained(root/repo)
    for im,row in zip(images,data):
        crops=[im]+[im.crop(box) for box in row["boxes"]]
        start=time.perf_counter()
        scores=clf(**prep(images=crops,return_tensors="pt")).logits.softmax(-1)
        pred=[[(clf.config.id2label[int(i)],round(float(v[i]),4)) for i in v.argsort(descending=True)[:3]] for v in scores]
        row[repo]=dict(seconds=round(time.perf_counter()-start,2),top3=pred)
        print(repo,[p[0] for p in pred],flush=True)
    out.write_text(json.dumps(data,indent=2))
    del clf
if (root/'clip/model_quantized.onnx').exists():
    import onnxruntime as ort
    from tokenizers import Tokenizer
    from transformers import CLIPImageProcessor
    path=root/'clip'
    tokenizer=Tokenizer.from_file(str(path/'tokenizer.json'))
    prep=CLIPImageProcessor.from_pretrained(path)
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=4
    model=ort.InferenceSession(str(path/'model_quantized.onnx'),opts,providers=['CPUExecutionProvider'])
    print([v.name for v in model.get_inputs()],[v.name for v in model.get_outputs()])
    labels=list(dict.fromkeys([s.replace('_',' ') for s in json.loads((root/'dima806/config.json').read_text())['id2label'].values()]+[
      'steamed white rice','vegetable pulao','fried rice','curd rice','vegetable khichdi','dahi plain yogurt','raita','poori fried bread','paratha','papad','samosa','idli','dosa','mixed vegetable sabzi','matar paneer','rajma masala','chutney','dal','salad','pickle','potato curry','hand','table','spoon','bag','empty plate','background']))
    texts=tokenizer.encode_batch(['a photo of '+label for label in labels])
    ids=np.full((len(labels),77),49407,dtype=np.int64)
    mask=np.zeros_like(ids)
    for i,t in enumerate(texts):
        ids[i,:len(t.ids)]=t.ids
        mask[i,:len(t.ids)]=1
    for im,row in zip(images,data):
        crops=[im]+[im.crop(box) for box in row['boxes']]
        start=time.perf_counter()
        inputs={'input_ids':ids,'attention_mask':mask,'pixel_values':prep(images=crops,return_tensors='np').pixel_values}
        logits=model.run(['logits_per_image'],{v.name:inputs[v.name] for v in model.get_inputs()})[0]
        scores=torch.tensor(logits).softmax(-1)
        pred=[[(labels[int(i)],round(float(v[i]),4)) for i in v.argsort(descending=True)[:3]] for v in scores]
        row['CLIP']=dict(seconds=round(time.perf_counter()-start,2),top3=pred)
        print('CLIP',[p[0] for p in pred])
    out.write_text(json.dumps(data,indent=2))
