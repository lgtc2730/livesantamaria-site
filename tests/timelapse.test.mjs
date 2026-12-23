import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../timelapse.js", import.meta.url), "utf8");

function loadTimelapse(fetch) {
  const context = {
    console: { log() {}, warn() {} },
    Date,
    document: { addEventListener() {} },
    fetch
  };

  vm.runInNewContext(
    `${source}\nglobalThis.timelapseTestApi = { TIMELAPSE_SOURCES, loadTimelapseIndex, renderTimelapseCameraSelector, renderTimelapseCamera };`,
    context
  );

  return context.timelapseTestApi;
}

test("loads the three configured timelapse sources", () => {
  const { TIMELAPSE_SOURCES } = loadTimelapse(async () => {
    throw new Error("fetch is not expected in this test");
  });

  assert.deepEqual(JSON.parse(JSON.stringify(TIMELAPSE_SOURCES)), [
    {
      id: "anjos-porto",
      baseUrl: "https://anjos-timelapse.livesantamaria.org"
    },
    {
      id: "malbusca-sunset",
      baseUrl: "https://malbusca-sunset-timelapse.livesantamaria.org"
    },
    {
      id: "marina-club-motard",
      baseUrl: "https://marina-club-motard-timelapse.livesantamaria.org"
    }
  ]);
});

test("keeps cameras from a healthy source when other sources fail", async () => {
  const { loadTimelapseIndex } = loadTimelapse(async url => {
    if (!url.startsWith("https://malbusca-sunset-timelapse.livesantamaria.org/")) {
      throw new Error("Source unavailable");
    }

    return {
      ok: true,
      async json() {
        return {
          updated: "2026-08-12T10:30:45+00:00",
          cameras: [
            {
              id: "malbusca-sunset",
              name: "Malbusca Sunset",
              enabled: true,
              currentThumb: "/thumbs/current.jpg"
            }
          ]
        };
      }
    };
  });

  const result = await loadTimelapseIndex();
  const cameras = JSON.parse(JSON.stringify(result.cameras));

  assert.equal(cameras.length, 1);
  assert.deepEqual(cameras[0], {
    id: "malbusca-sunset",
    name: "Malbusca Sunset",
    enabled: true,
    currentThumb: "/thumbs/current.jpg",
    sourceId: "malbusca-sunset",
    baseUrl: "https://malbusca-sunset-timelapse.livesantamaria.org",
    indexUpdated: "2026-08-12T10:30:45+00:00"
  });
});


test("aggregates the three nodes, preserving technical ids and rendering public names and media URLs", async () => {
  const nodes = [
    ["anjos-timelapse", "anjos-porto", "Anjos-Porto", "Anjos-Porto"],
    ["malbusca-sunset-timelapse", "malbusca-sunset-cam", "malbusca-sunset-cam", "Malbusca-Sunset"],
    ["marina-club-motard-timelapse", "marina-club-motard-cam", "marina-club-motard-cam", "Marina – Clube Motard"]
  ];
  const requests = [];
  const { loadTimelapseIndex, renderTimelapseCameraSelector, renderTimelapseCamera } = loadTimelapse(async (url, options) => {
    requests.push(url);
    assert.equal(options.cache, "no-store");
    const node = nodes.find(([host]) => url.startsWith(`https://${host}.livesantamaria.org/index.json?t=`));
    assert.ok(node, url);
    const [, id, name] = node;
    return { ok: true, async json() {
      return { updated: "2026-12-23T11:40:00-01:00", cameras: [{
        id, name, enabled: true, currentThumb: "/thumbs/current.jpg",
        today: [{ hour: "06:00", thumb: "/thumbs/today/06.jpg" }],
        latest: { dayVideo: "/latest/latest-day.mp4", dayThumb: "/thumbs/daily/latest-day.jpg" },
        daily: [{ date: "2026-12-23" }, { date: "2026-12-22", video: "/daily/2026-12-22.mp4", thumb: "/thumbs/daily/2026-12-22.jpg" }],
        weekly: { video: "/weekly/latest-week.mp4", thumb: "/thumbs/weekly/latest-week.jpg" }
      }] };
    } };
  });
  const { cameras } = await loadTimelapseIndex();
  assert.equal(requests.length, 3);
  assert.equal(cameras.length, 3);
  const selector = renderTimelapseCameraSelector(cameras);
  for (const [index, [host, id, , name]] of nodes.entries()) {
    const camera = cameras[index];
    assert.equal(camera.id, id);
    assert.equal(camera.name, name);
    assert.equal(camera.baseUrl, `https://${host}.livesantamaria.org`);
    assert.ok(selector.includes(`data-timelapse-camera="${id}"`));
    assert.ok(selector.includes(`<span>${name}</span>`));
    const html = renderTimelapseCamera(camera);
    for (const path of ["/thumbs/current.jpg", "/thumbs/today/06.jpg", "/latest/latest-day.mp4", "/daily/2026-12-22.mp4", "/weekly/latest-week.mp4"]) {
      assert.ok(html.includes(`${camera.baseUrl}${path}`), path);
    }
  }
});
