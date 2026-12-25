# Photo recognition and nutrition review

The photo endpoint accepts supportsReview from clients that can display uncounted items. With at least four dishes or an uncertain match, it may ask one unused configured provider to suggest additions when more than 4.5 seconds remain. The second attempt has a 2.4 second deadline. Set VISION_SECOND_OPINION to off to disable it. An attempt uses provider capacity. One successful scan uses one user slot. A suggestion contributes nothing until selected.

The app sends the original dish and the final choice after a photo meal has a receipt. Retries use the same mutation ID. Feedback is best effort, so a failed feedback request does not reject a saved meal. The last 100 saved choices for that account rank replacements. This is suggestion ranking and does not train a model. No photo is saved in the feedback tables.

## Nutrition review in Supabase

Use the protected Table Editor for food_candidates. Filter status to pending. Compare the identity, cooked state, ingredients and per-100g values with a reputable source. Check calories, protein, carbs, fat and fiber. Correct the name and nutrition object if needed. Set status to approved only after independent review, otherwise leave pending or mark rejected. Approval makes those values available for matching photo requests. Existing IFCT records win. Only one approved row per lowercased name is allowed. Deleting the originating account removes its candidate. Reviewed entries are not automatically inserted into manual search.

The initial recipe estimates are Dal Chawal, Rajma Chawal and Chole Chawal. Each uses 150 g cooked rice and 150 g of the corresponding cooked dish. They are estimates and require both catalog records. No raw ingredient conversions are inferred.

## Two-image check

The same two consented images were resized to 1024 px width and encoded as JPEG at quality 80. Each provider ran once per photo from Supabase with the deployed prompt, temperature 0.2, 180 output tokens and a 15 s observation window. Times include response parsing. No independently verified food labels were supplied.

| Provider | First thali | Poori plate |
| --- | --- | --- |
| Cloudflare Llama 3.2 11B | 2038 ms, Gulab Jamun, Chana Masala, Aloo Gobi, two Naan, Raita, Dal | 1083 ms, Chana Masala, three Pooris, Raita |
| Groq Qwen 3.8 27B | 563 ms, Samosa, Raita, Chana Masala, Dal Makhani, Rogan Josh, Naan | 988 ms, Curd, Chana Masala, three Phulkas |
| OpenRouter free | 15001 ms timeout | 5633 ms, Particle 1 free returned no usable content |

Both successful providers missed the visible rice on plate one. Cloudflare used 31.19 and 29.84 neurons. Groq used 1906 and 1884 total tokens. OpenRouter key checks returned HTTP 200. A separate diagnostic retry requesting no reasoning and 512 output tokens returned 504 and 503 respectively. Keep this retry separate from the comparison.
For a provider comparison use consented images, the same compression, prompt and serving definitions across models, and independently labeled dish identities and piece counts. Track missed and extra foods, count errors, usable responses within the app deadline, median latency, provider calls and cost per confirmed meal. Do not use individual correction histories as ground truth.

## Preprocessing benchmark

Two supplied images, same JPEG resize (width 1024, quality 80). The normalized plate and tiled detail views use quality 84. The detail prompt asks for distinct items across four overlapping, texture-centred regions. These are approximate regions, not plate divider masks. Timings are successful provider calls in milliseconds, excluding device work and failed attempts. Groq rate-limited four requests and Cloudflare returned prose on both first-pass detail prompts. Retried with spaced calls and a shorter detail prompt.

| Photo and provider | Original | Normalized | Four-region board |
| --- | --- | --- | --- |
| 1 Cloudflare | 3099 · Gulab Jamun, Naan x2, Aloo Gobi, Chana Masala, Dal Makhani, Rice | 1767 · Gulab Jamun, Chana Masala, Aloo Gobi, Naan, Rice | 1649 · Gulab Jamun x2, Chana Masala, Aloo Matar, Naan x3 |
| 1 Groq | 424 · Butter Naan, Dal Makhani, Paneer Butter Masala, Chana Masala, Matar Makhani, Tandoori Sausage | 438 · Lassi, Steamed rice, Tandoori roti, Butter chicken, Matar paneer, Aloo gobi, Dal | 564 · Samosa, Naan, Dal, Chana Masala, Rice |
| 2 Cloudflare | 1611 · Chana Masala, Poori x3, Raita | 1387 · Chana Masala, Poori x3, Dahi | 2196 · Chana Masala x2, Raita, Poori x4 |
| 2 Groq | 624 · Curd, Chana Masala, Phulka x3 | 472 · Matar ki dal, Curd, Papad x4 | 731 · Chana Masala, Curd, Papad x3 |

Illustrative visual checks only. On photo 1 check rice, flatbread and syrup dessert. On photo 2 check poori, chickpeas and yogurt-based side. Ignore counts and exact recipe. Cloudflare matched 6/6 before and after, Groq 3/6 before and after. This misses false positives and is not an accuracy estimate. No measured improvement in this limited check.

Authenticated endpoint verification with a temporary user took 5203 ms for photo 1 and 1923 ms for photo 2 after preprocessing. Only photo 1 used a second provider. The first scan included white rice, with vegetable pulao and mixed sabzi available as optional additions. Review possible duplicate rice dishes before adding. Plate counts come from the primary response only.

## Local Hugging Face comparison

The same two source photos ran on CPU. No photos were sent to Hugging Face. The Cloudflare comparator is the normalized full image from the preprocessing benchmark above. This compares pipelines, not model architectures in isolation.

[Apache-2.0 SlimSAM](https://huggingface.co/nielsr/slimsam-77-uniform) was prompted with a fixed 6 by 6 point grid. Mask filtering and overlap suppression produced eight and seven candidate regions, including background. No manual crop selection. Run each classifier once on the whole image and once per region in a single batch. The raw JSON lists the whole image first followed by regions in box order. Each entry has three ranked labels. Only the top prediction per region is used for the coverage check. The classifiers cannot count servings. No annotated masks are available to measure segmentation IoU.

| Pipeline | Photo 1 hits | Photo 2 hits | Coverage | Seconds per photo, including segmentation |
| --- | --- | --- | --- | --- |
| Cloudflare normalized | Rice, flatbread, syrup sweet | Poori, chickpeas, yogurt | 6/6 | 1.77, 1.39 |
| SlimSAM + [Dima ViT](https://huggingface.co/dima806/indian_food_image_detection) | Flatbread, syrup sweet | Chickpeas | 3/6 | 10.44, 8.05 |
| SlimSAM + [Sarthak ViT](https://huggingface.co/Sarthak003/finetuned-indian-food-80cls) | Flatbread, syrup sweet | None under strict poori rule | 2/6 | 10.96, 8.25 |
| SlimSAM + [quantized CLIP](https://huggingface.co/Xenova/clip-vit-base-patch32) | None under strict bread and rice rules | Poori, chickpeas, yogurt | 3/6 | 11.79, 9.74 |

This measures whether a label appeared anywhere on the correct plate, even on an overlapping or misplaced crop. It does not penalize false positives. Dal puri was not counted as plain poori, biryani was not counted as plain rice or pulao, and fried poori was not counted as roti or naan. Accepting dal puri as a broad poori match would give Sarthak 3/6. The first photo's mixed vegetable identity and exact gravy labels were not independently confirmed. Do not infer overall accuracy or an accuracy gain from this small comparison.

Both Indian classifiers have 80 fixed labels. CLIP used the Dima labels plus common Indian dishes and background words listed in the script, including the test targets. No model was trained on these images. Local processing avoids inference API charges but requires device compute and memory. Times exclude loading weights and reflect a single CPU run. No production changes.

To reproduce, use Python with torch, transformers 4.57.4, Pillow, numpy, tokenizers and onnxruntime. Place the config, preprocessor config and safetensors in cache subfolders nielsr, dima806 and Sarthak003 respectively. The clip folder takes tokenizer.json, preprocessor_config.json and the flattened onnx/model_quantized.onnx file. Tested Hub revision prefixes were 72a5ae6c, 2f9d1eeb, a2f3efa2 and 6b7c5237 respectively.

    python tools/benchmark_thali.py CACHE_FOLDER NEW_RESULTS.json PHOTO_1.jpeg PHOTO_2.jpeg
