import { test, expect } from '@playwright/test';

test('local GIF persists, really pauses, honors reduced motion, and rejects executable backgrounds', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('centipede_first_run_completed', 'true'));
  await page.goto('/');
  await expect(page.getByAltText('Illuminated metallic centipede curled around Earth')).toBeVisible();
  await expect.poll(() => page.getByAltText('Illuminated metallic centipede curled around Earth').evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 1000)).toBe(true);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  const picker = page.locator('input[type=file]');
  // A real tiny GIF, decoded by the browser and stored by the normal file picker handler.
  await picker.setInputFiles({ name: 'local-test.gif', mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') });
  await expect(page.getByRole('status').filter({ hasText: 'Saved local-test.gif' })).toBeVisible();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Home', exact: true }).click();
  const image = page.getByAltText('local-test.gif');
  await expect(image).toBeVisible();
  const stillUrl = await image.getAttribute('src');
  await page.getByRole('button', { name: 'Play background', exact: true }).click();
  await expect(image).not.toHaveAttribute('src', stillUrl!);
  await page.getByRole('button', { name: 'Pause background', exact: true }).click();
  await expect(image).toHaveAttribute('src', stillUrl!);
  await page.reload();
  await expect(page.getByAltText('local-test.gif')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play background', exact: true })).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByRole('button', { name: 'Reduced motion: still preview' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/home-media-reduced-motion.png' });
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  await picker.setInputFiles({ name: 'danger.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>window.bad=true</script></svg>') });
  await expect(page.getByRole('status').filter({ hasText: 'SVG and web pages are not accepted' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove custom background', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Removed the saved custom background' })).toBeVisible();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByAltText('Illuminated metallic centipede curled around Earth')).toBeVisible();
  await page.getByAltText('Illuminated metallic centipede curled around Earth').evaluate((element: HTMLImageElement) => element.decode());
  await expect.poll(() => page.getByAltText('Illuminated metallic centipede curled around Earth').evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 1000 && element.getBoundingClientRect().width > 500)).toBe(true);
  await page.screenshot({ path: 'test-results/home-media-signature-art.png' });
});

test('real video releases the old decoder on pause, offscreen and Home unmount', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('centipede_first_run_completed', 'true'));
  await page.goto('/');
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/local-background.webm');
  await expect(page.getByRole('status').filter({ hasText: 'Saved local-background.webm' })).toBeVisible();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Home', exact: true }).click();
  const start = async () => {
    await page.getByRole('button', { name: 'Play background', exact: true }).click();
    await expect.poll(() => page.locator('video').evaluate((element: HTMLVideoElement) => element.readyState >= 2 && !element.paused && element.videoWidth === 16)).toBe(true);
    return page.locator('video').elementHandle();
  };
  const paused = await start();
  await page.getByRole('button', { name: 'Pause background', exact: true }).click();
  await expect.poll(() => paused!.evaluate((element: HTMLVideoElement) => element.paused && !element.getAttribute('src') && element.readyState === HTMLMediaElement.HAVE_NOTHING)).toBe(true);
  const scrolled = await start();
  await page.getByText('Everyday apps', { exact: true }).scrollIntoViewIfNeeded();
  await page.getByText('Centipede tools', { exact: true }).scrollIntoViewIfNeeded();
  await expect.poll(() => scrolled!.evaluate((element: HTMLVideoElement) => element.paused && !element.getAttribute('src') && element.readyState === HTMLMediaElement.HAVE_NOTHING)).toBe(true);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Home', exact: true }).click();
  const detached = await start();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  await expect.poll(() => detached!.evaluate((element: HTMLVideoElement) => !element.isConnected && element.paused && !element.getAttribute('src') && element.readyState === HTMLMediaElement.HAVE_NOTHING)).toBe(true);
});


test('signature wallpaper spans the desktop and stays behind scrollable Home, with saved choices preserved', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('centipede_first_run_completed', 'true'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const wallpaper = page.getByTestId('signature-desktop-wallpaper');
  const image = wallpaper.getByAltText('Illuminated metallic centipede curled around Earth');
  await expect(image).toBeVisible();
  await image.evaluate((element: HTMLImageElement) => element.decode());
  const before = await wallpaper.boundingBox();
  const main = await page.getByRole('main').boundingBox();
  expect(before).not.toBeNull();
  expect(main).not.toBeNull();
  expect(before!.height).toBeGreaterThan(500);
  expect(before!.height).toBeCloseTo(main!.height, 0);
  expect(before!.width).toBeCloseTo(main!.width, 0);
  await expect(image).toHaveCSS('object-fit', 'contain');
  await page.getByText('Centipede tools', { exact: true }).scrollIntoViewIfNeeded();
  expect(await wallpaper.boundingBox()).toEqual(before);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(wallpaper).toHaveCount(0);
  await page.getByRole('button', { name: /Space Nebula/ }).click();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Home', exact: true }).click();
  await expect(wallpaper).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Space Nebula animated home scene' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('img', { name: 'Space Nebula animated home scene' })).toBeVisible();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /Centipede Earth artwork/ }).click();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button', { name: 'Home', exact: true }).click();
  await expect(image).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(image).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/signature-desktop-mobile.png' });
});


test('background settings show actual distinct still renderings and local app shortcuts are explicit',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('centipede_first_run_completed','true'));
  await page.goto('/');
  const home=page.getByRole('region',{name:'Everyday apps'});
  await expect(home.getByRole('link',{name:'Open Documents locally'})).toHaveAttribute('href','centipede-app://open/writer');
  await expect(home.getByRole('link',{name:'Open File manager locally'})).toHaveAttribute('href','centipede-app://open/files');
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Settings',exact:true}).click();
  const section=page.getByRole('region',{name:'Home screen visual'});
  const canvases=section.locator('canvas');
  await expect(canvases).toHaveCount(4);
  // Check decoded pixels, not PNG encoder output. All thumbnails must have
  // actual colored content, a fixed backing size, and distinct scene hashes.
  const readFrames=()=>canvases.evaluateAll(nodes=>nodes.map(node=>{
    const c=node as HTMLCanvasElement;
    const pixels=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;
    let hash=2166136261, colored=0;
    for(let i=0;i<pixels.length;i+=4){
      hash=Math.imul(hash^pixels[i],16777619);
      hash=Math.imul(hash^pixels[i+1],16777619);
      hash=Math.imul(hash^pixels[i+2],16777619);
      if(Math.max(pixels[i],pixels[i+1],pixels[i+2])>40)colored++;
    }
    return {width:c.width,height:c.height,hash:hash>>>0,colored};
  }));
  await expect.poll(async()=>{
    const frames=await readFrames();
    return frames.length===4 && frames.every(f=>f.width===320&&f.height===180&&f.colored>100)&&new Set(frames.map(f=>f.hash)).size===4;
  }).toBe(true);
  const before=await readFrames();
  await section.getByRole('button',{name:/Neon Dragon/}).scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  expect(await readFrames()).toEqual(before);
  await page.setViewportSize({width:390,height:844});
  await section.getByRole('button',{name:/Abstract Orb/}).scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  expect(await readFrames()).toEqual(before);
  await expect(section.getByText('No custom background saved')).toBeVisible();
});
