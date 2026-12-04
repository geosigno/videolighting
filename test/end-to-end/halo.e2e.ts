import { expect, test } from "@playwright/test";
import { open, stopAndKeepHost, stops } from "./helpers.js";

/** The halo on the reference page: color bands around the video. */
test.describe("halo", () => {
  test("shows the edge color unchanged", async ({ page }) => {
    await open(page, { effects: ["halo"] });
    // Bands are top, right, bottom, left: the left one runs down the red strip.
    await expect
      .poll(async () => (await stops(page, '[data-vl="halo"] > div', 3)).length)
      .toBeGreaterThan(6);
    const left = await stops(page, '[data-vl="halo"] > div', 3);
    const [r = 0, g = 0, b = 0] = left[Math.floor(left.length / 2)] ?? [];
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(80);
    expect(b).toBeLessThan(80);
  });

  test("paints a color that is not at full strength brighter and more transparent", async ({
    page,
  }) => {
    await open(page, { effects: ["halo"] });
    // The top band runs along the green strip, (0, 200, 0): the same light over
    // black, and no shadow over a light page.
    await expect
      .poll(async () => (await stops(page, '[data-vl="halo"] > div', 0)).length)
      .toBeGreaterThan(6);
    const top = await stops(page, '[data-vl="halo"] > div', 0);
    const [r = 0, g = 0, b = 0, alpha = 0] =
      top[Math.floor(top.length / 2)] ?? [];
    expect([r, g, b]).toEqual([0, 255, 0]);
    // WebKit decodes this green up to 18 levels away from the two others.
    expect(Math.abs(alpha * 255 - 200)).toBeLessThan(25);
  });

  test("fills a rounded video's corners without drawing twice there", async ({
    page,
  }) => {
    await open(page, { effects: ["halo"] });
    // Bands are top, right, bottom, left; the layer has the video's size.
    const found = await page.evaluate(() => {
      const layer = document.querySelector('[data-vl="halo"]');
      const box = layer?.getBoundingClientRect() as DOMRect;
      const [top, right, bottom, left] = Array.from(
        layer?.children ?? [],
        (band) => band.getBoundingClientRect()
      );
      return {
        // Top and bottom run under the video, past any corner radius...
        deep: [top.bottom - box.top, box.bottom - bottom.top].map(
          (depth) => depth >= box.height / 2
        ),
        // ...the sides stop at its edge, so no two bands overlap.
        sides: [box.right - right.left, left.right - box.left],
      };
    });
    expect(found).toEqual({ deep: [true, true], sides: [0, 0] });
  });

  test("reach and opacity are settings of the halo, and win over the CSS variables", async ({
    page,
  }) => {
    await open(page, { effects: [] });
    const found = await page.evaluate(() => {
      const video = document.querySelector<HTMLVideoElement>(
        '[data-testid="video"]'
      );
      const host = video?.parentElement;
      if (!(video && host && window.glowApi)) {
        return;
      }
      host.style.setProperty("--vl-reach", "10px");
      const stop = window.glowApi.halo(video, host, {
        opacity: 0.6,
        reach: 200,
      });
      const layer = host.querySelector<HTMLElement>('[data-vl="halo"]');
      // Bands are top, right, bottom, left: the left one is `reach` wide.
      const left = layer?.children[3]?.getBoundingClientRect().width;
      const opacity = layer?.style.getPropertyValue("--vl-opacity");
      stop();
      return { left, opacity };
    });
    expect(found).toEqual({ left: 200, opacity: "0.6" });
  });

  test("the natural variant is one blurred layer, sized by reach like the bands", async ({
    page,
  }) => {
    await open(page, { effects: [] });
    const found = await page.evaluate(() => {
      const video = document.querySelector<HTMLVideoElement>(
        '[data-testid="video"]'
      );
      const host = video?.parentElement;
      const api = window.glowApi;
      if (!(video && host && api)) {
        return;
      }
      const read = (options: { reach?: number }) => {
        const stop = api.halo(video, host, {
          ...options,
          variant: "natural",
        });
        const layer = host.querySelector<HTMLElement>('[data-vl="halo"]');
        const style = layer ? getComputedStyle(layer) : undefined;
        const result = {
          // Rounded: each engine keeps its own decimals.
          blur: Math.round(Number.parseFloat(style?.filter.slice(5) ?? "")),
          // The left band: a quarter of the reach outside, twice the blur under the video.
          left: Math.round(
            layer?.children[3]?.getBoundingClientRect().width ?? -1
          ),
          opacity: style?.opacity,
          // No piece has a filter or a mask of its own.
          pieces: Array.from(layer?.children ?? []).filter((piece) => {
            const own = getComputedStyle(piece);
            return own.filter !== "none" || own.maskImage !== "none";
          }).length,
        };
        stop();
        return result;
      };
      return [read({}), read({ reach: 200 }), read({ reach: 0 })];
    });
    expect(found).toEqual([
      { blur: 38, left: 111, opacity: "0.85", pieces: 0 },
      { blur: 54, left: 158, opacity: "0.85", pieces: 0 },
      // A reach of 0 draws nothing, as with the bands.
      { blur: 0, left: 0, opacity: "0.85", pieces: 0 },
    ]);
  });

  test("corners follow the rounded shape the eye sees", async ({ page }) => {
    await open(page, { effects: [] });
    const found = await page.evaluate(async () => {
      // The video, the two elements around it, and the halo's element above them.
      const video = document.querySelector<HTMLVideoElement>(
        '[data-testid="video"]'
      );
      const wrapper = video?.parentElement;
      const outer = wrapper?.parentElement;
      const host = outer?.parentElement;
      const api = window.glowApi;
      if (!(video && wrapper && outer && host && api)) {
        return;
      }
      const shape = (
        element: HTMLElement,
        overflow: string,
        radius: string
      ) => {
        element.style.overflow = overflow;
        element.style.borderRadius = radius;
      };
      /** Start a halo and let it measure: the radii come with the first resize observation. */
      const start = async () => {
        const stop = api.halo(video, host);
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done))
        );
        return stop;
      };
      /** The four radii the halo measured, then where its top band starts and ends. */
      const read = () => {
        const layer = host.querySelector<HTMLElement>('[data-vl="halo"]');
        const top = layer?.children[0]?.getBoundingClientRect();
        const box = layer?.getBoundingClientRect();
        return [
          ...["top-left", "top-right", "bottom-right", "bottom-left"].map(
            (corner) => layer?.style.getPropertyValue(`--vl-radius-${corner}`)
          ),
          Math.round((top?.left ?? 0) - (box?.left ?? 0)),
          Math.round((box?.right ?? 0) - (top?.right ?? 0)),
        ].join(" ");
      };
      const once = async () => {
        const stop = await start();
        const seen = read();
        stop();
        return seen;
      };

      shape(outer, "visible", "0px");
      shape(wrapper, "hidden", "0px");
      shape(video, "", "24px");
      const roundedVideo = await once();
      shape(video, "", "0px");
      shape(wrapper, "hidden", "32px");
      const roundedWrapper = await once();
      shape(wrapper, "hidden", "0px");
      const squareWrapper = await once();
      // A player's own square clip inside a rounded card: the card shows.
      shape(outer, "hidden", "32px");
      const squareInRounded = await once();
      shape(outer, "visible", "0px");
      shape(wrapper, "visible", "32px");
      const notClipped = await once();
      // 10% of 480 x 270 is an ellipse of 48 x 27: its smaller radius counts.
      shape(wrapper, "hidden", "10% 8px 0px 16px");
      const eachCorner = await once();

      shape(wrapper, "hidden", "32px");
      wrapper.style.transition = "border-radius 50ms";
      const stop = await start();
      const ended = new Promise((done) =>
        wrapper.addEventListener("transitionend", done, { once: true })
      );
      wrapper.style.borderRadius = "100px";
      await ended;
      const transitioned = read();
      // The backing comes right after the halo layer and takes the same shape.
      const backing = host.querySelector('[data-vl="halo"] + div');
      const backingRadius = backing
        ? getComputedStyle(backing).borderRadius
        : "";
      stop();
      return {
        backingRadius,
        eachCorner,
        notClipped,
        roundedVideo,
        roundedWrapper,
        squareInRounded,
        squareWrapper,
        transitioned,
      };
    });
    expect(found).toEqual({
      backingRadius: "100px",
      eachCorner: "27px 8px 0px 16px 27 8",
      notClipped: "0px 0px 0px 0px 0 0",
      roundedVideo: "24px 24px 24px 24px 24 24",
      roundedWrapper: "32px 32px 32px 32px 32 32",
      squareInRounded: "32px 32px 32px 32px 32 32",
      squareWrapper: "0px 0px 0px 0px 0 0",
      transitioned: "100px 100px 100px 100px 100 100",
    });
  });

  test("layer is added and removed", async ({ page }) => {
    await open(page, { effects: ["halo"] });
    await expect(page.locator('[data-vl="halo"]')).toHaveCount(1);
    await expect(page.locator('[data-vl="halo"] + div')).toHaveCount(1);
    await stopAndKeepHost(page, "halo");
    // The backing has no data-vl: look for any layer left in the kept host.
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { kept?: Element }).kept?.querySelectorAll(
            '[aria-hidden="true"]'
          ).length
      )
    ).toBe(0);
  });

  /** The halo is a sibling placed behind the player, not its parent. */
  for (const variant of ["natural", "vibrant"] as const) {
    test(`reach 0 paints nothing in the corners of a rounded player next to the halo (${variant})`, async ({
      page,
    }) => {
      await open(page, { effects: [] });
      const box = await page.evaluate((chosen) => {
        const video = document.querySelector<HTMLVideoElement>(
          '[data-testid="video"]'
        );
        const api = window.glowApi;
        if (!(video && api)) {
          throw new Error("no video");
        }
        const stage = document.createElement("div");
        stage.style.cssText =
          "position:fixed;left:100px;top:100px;width:480px;height:270px;z-index:9999;isolation:isolate;background:#fff";
        const glow = document.createElement("div");
        glow.style.cssText =
          "position:absolute;inset:0;z-index:-1;pointer-events:none;border-radius:32px";
        const player = document.createElement("div");
        player.style.cssText = "position:absolute;inset:0;z-index:1";
        const rounded = document.createElement("div");
        rounded.style.cssText =
          "overflow:hidden;background:#000;border-radius:32px;height:270px";
        const wrapper = document.createElement("div");
        video.style.cssText = "display:block;width:480px;height:270px";
        wrapper.append(video);
        rounded.append(wrapper);
        player.append(rounded);
        stage.append(glow, player);
        document.body.append(stage);
        document.body.style.background = "#fff";
        api.halo(video, glow, { opacity: 1, reach: 0, variant: chosen });
        return stage.getBoundingClientRect().toJSON();
      }, variant);
      // Wait until the corner patches are painted: a blank pixel proves nothing before.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.querySelector<HTMLElement>(
                '[data-vl="halo"] > div:last-child'
              )?.style.backgroundColor
          )
        )
        .toBeTruthy();
      const shot = await page.screenshot({
        clip: { height: 4, width: 4, x: box.x, y: box.y },
      });
      const pixel = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context?.drawImage(image, 0, 0);
        return Array.from(context?.getImageData(1, 1, 1, 1).data ?? []);
      }, shot.toString("base64"));
      expect(pixel).toEqual([255, 255, 255, 255]);
    });
  }
  test("next to the video, the halo stops looking for corners at the parent they share", async ({
    page,
  }) => {
    await open(page, { effects: [] });
    const radius = await page.evaluate(async () => {
      const video = document.querySelector<HTMLVideoElement>(
        '[data-testid="video"]'
      );
      const api = window.glowApi;
      if (!(video && api)) {
        throw new Error("no video");
      }
      // A rounded card that clips both: the square video must keep square corners.
      const card = document.createElement("div");
      card.style.cssText =
        "position:relative;width:480px;height:270px;overflow:hidden;border-radius:40px";
      const glow = document.createElement("div");
      glow.style.cssText = "position:absolute;inset:0";
      const player = document.createElement("div");
      player.style.cssText = "position:absolute;inset:0";
      video.style.cssText = "display:block;width:480px;height:270px";
      player.append(video);
      card.append(glow, player);
      document.body.append(card);
      const stop = api.halo(video, glow);
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done))
      );
      const found = glow
        .querySelector<HTMLElement>('[data-vl="halo"]')
        ?.style.getPropertyValue("--vl-radius-top-left");
      stop();
      return found;
    });
    expect(radius).toBe("0px");
  });
});
