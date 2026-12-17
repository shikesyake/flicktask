// Rasterizes public/icon.svg into the PNG sizes the manifest and Android need.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const svg = readFileSync(new URL("../public/icon.svg", import.meta.url), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
async function shot(size, file, maskable = false) {
  await page.setViewportSize({ width: size, height: size });
  const inner = maskable ? Math.round(size * 0.8) : size;
  await page.setContent(
    `<html><body style="margin:0;display:grid;place-items:center;width:${size}px;height:${size}px;background:${maskable ? "#f4f6fb" : "transparent"}">` +
      `<div style="width:${inner}px;height:${inner}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`,
  );
  await page.screenshot({ path: new URL(`../public/icons/${file}`, import.meta.url).pathname, omitBackground: !maskable });
}
await shot(192, "icon-192.png");
await shot(512, "icon-512.png");
await shot(512, "maskable-512.png", true);
await browser.close();

// Android launcher icons and splash image for the TWA.
const android = new URL("../android/app/src/main/res/", import.meta.url).pathname;
const b2 = await chromium.launch();
const p2 = await b2.newPage();
for (const [dir, size] of [["mipmap-mdpi", 48], ["mipmap-hdpi", 72], ["mipmap-xhdpi", 96], ["mipmap-xxhdpi", 144], ["mipmap-xxxhdpi", 192]]) {
  await p2.setViewportSize({ width: size, height: size });
  await p2.setContent(`<html><body style="margin:0">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
  await p2.screenshot({ path: `${android}${dir}/ic_launcher.png`, omitBackground: true });
}
await p2.setViewportSize({ width: 288, height: 288 });
await p2.setContent(`<html><body style="margin:0">${svg.replace("<svg ", `<svg width="288" height="288" `)}</body></html>`);
await p2.screenshot({ path: `${android}drawable/splash.png`, omitBackground: true });
await b2.close();
