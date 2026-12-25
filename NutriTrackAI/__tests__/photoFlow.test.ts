import { afterEach, expect, it, vi } from 'vitest';
import { detectFoodFromPhoto } from '../lib/foodDetect';

const { resize, prep, request } = vi.hoisted(() => ({
  resize: vi.fn(), prep: vi.fn(), request: vi.fn(),
}));
vi.mock('react-native', () => ({ Image: { getSize: (_: string, ok: Function) => ok(900, 1600) } }));
vi.mock('expo-file-system/legacy', () => ({ getInfoAsync: async () => ({ exists: true, size: 120000 }) }));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: resize, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('../lib/plateImage', () => ({ preparePlate: prep, jpeg: () => 'board' }));
vi.mock('../lib/nutritionLookup', () => ({}));
vi.mock('../lib/supabase', () => ({ supabase: { auth: { getSession: async () =>
  ({ data: { session: { access_token: 'test' } } }) } } }));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

function setup() {
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', 'https://example.invalid');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', 'mock');
  vi.stubGlobal('fetch', request);
  resize.mockResolvedValueOnce({ uri: 'full.jpg', base64: 'full' })
    .mockResolvedValueOnce({ uri: 'small.jpg', base64: 'small' });
  prep.mockReturnValue({ board: {} });
  request.mockResolvedValue(Response.json({ tier: 'api', foods: [{ name: 'Rice' }] }));
}
it('sends the full JPEG and prepares compartments on the smaller copy only', async () => {
  setup();
  await detectFoodFromPhoto('test.jpg', new AbortController().signal);
  expect(resize.mock.calls[1][1]).toEqual([{resize: {height: 512}}]);
  expect(prep).toHaveBeenCalledWith('small');
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({imageBase64: 'full', compartmentImage: 'board'});
});
it('keeps the primary image if optional processing fails', async () => {
  setup();
  prep.mockImplementation(() => { throw new Error('codec'); });
  expect((await detectFoodFromPhoto('test.jpg', new AbortController().signal)).tier).toBe('api');
  expect(JSON.parse(request.mock.calls[0][1].body).imageBase64).toBe('full');
});
it('stops before upload on cancellation', async () => {
  setup();
  const controller = new AbortController();
  prep.mockImplementation(() => { controller.abort(); return { board: {} }; });
  await detectFoodFromPhoto('test.jpg', controller.signal);
  expect(request).not.toHaveBeenCalled();
});
it('distinguishes a server timeout from a failed photo match', async () => {
  setup();
  request.mockResolvedValue(Response.json({}, { status: 504 }));
  expect(await detectFoodFromPhoto('test.jpg', new AbortController().signal)).toEqual({tier:'manual', reason:'timeout'});
});
