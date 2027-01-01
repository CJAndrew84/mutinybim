# SPDX-License-Identifier: Apache-2.0
"""Run against a disposable locally served Civil build; real Chromium mobile viewport."""
import asyncio, os, pathlib, sys
from playwright.async_api import async_playwright

async def run(browser, name, output, gpu):
    context = await browser.new_context(viewport={"width":393,"height":851},device_scale_factor=2.75,is_mobile=True,has_touch=True)
    page=await context.new_page()
    page.on("pageerror",lambda err: print(name,"pageerror",err,flush=True))
    await page.goto("http://127.0.0.1:8097/",wait_until="domcontentloaded",timeout=120000)
    options=page.locator('[aria-label="Design options and scenarios"]')
    if not await options.count(): options=page.get_by_role("button",name="Design options",exact=True)
    await options.click(timeout=120000)
    await page.get_by_role("button",name=name,exact=True).click()
    await page.get_by_role("button",name="Generate geographic options",exact=True).click()
    open_button=page.get_by_role("button",name="Open selected options in Civil workspace (3)",exact=True)
    await open_button.wait_for(timeout=240000)
    await open_button.click()
    panel=page.get_by_test_id("geographic-context-panel")
    await panel.wait_for(timeout=240000)
    await panel.get_by_text("Live comparison · 3 alternatives",exact=True).wait_for(timeout=240000)
    await panel.get_by_text("native corridor mesh bodies",exact=False).wait_for(timeout=240000)
    await page.get_by_label("Context layer").select_option("3")
    assert await page.get_by_label("Context layer").input_value()=="3"
    text=await panel.inner_text()
    assert all(n in text for n in ["Balanced","Environment-led","Geometry-led"])
    print(name, "mobile 393×851",await panel.inner_text(), "url", page.url,flush=True)
    await page.screenshot(path=str(output/(name.split(" ")[0]+"-"+gpu+".png")))
    await page.get_by_label("Context layer").select_option("-1")
    await page.screenshot(path=str(output/(name.split(" ")[0]+"-"+gpu+"-all.png")))
    await context.close()
async def main():
    output=pathlib.Path(sys.argv[1]);output.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as p:
        gpu=os.environ.get("QA_GPU","webgl")
        args=["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] if gpu=="webgl" else ["--no-sandbox","--disable-dev-shm-usage","--disable-webgl"]
        browser=await p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),headless=True,args=args)
        try:
            for name in ["Chesterfield–Staveley bypass","HS2 · Birmingham–Leeds"]:
                await run(browser,name,output,gpu)
        finally: await browser.close()
asyncio.run(main())
