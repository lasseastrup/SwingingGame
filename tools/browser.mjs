/**
 * The browser the tools draw with, as options for Playwright's `chromium.launch`. It is the one that is there: CHROME=path,
 * or the harness's Chromium at /opt/pw-browsers with software WebGL, or on Windows the Chrome that is installed. There it
 * draws as it does for whoever plays, through Direct3D and Microsoft's shader compiler, with or without a graphics card in
 * the machine (docs/DESIGN.md §15.7).
 *
 * `card`: the graphics card draws everything, 2D canvases too, as on a real computer (Mesa's software driver stands in
 * for it; slower).
 */
export function browser({ card = false } = {}) {
  const windows = process.platform === 'win32';
  const driver = windows ? ['--use-angle=d3d11'] : card ? ['--use-angle=gl-egl', '--enable-gpu-rasterization'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return {
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : windows ? { channel: 'chrome' } : { executablePath: '/opt/pw-browsers/chromium' }),
    headless: true,
    args: ['--use-gl=angle', ...driver, '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  };
}
