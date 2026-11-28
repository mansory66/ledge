// Ledge Setup: reads the host's view of this PC and the device about once a second and shows the
// one thing to do next. Every step is checked by the host, so nothing here waits for a "Next".

const ORDER = ["driver", "connect", "trust", "devmode", "wifi", "unplug"];
const $ = (id) => document.getElementById(id);
const device = $("device");
const screen = $("screen");

let last = null; // the host's latest answer
let restarting = false; // the device left the cable during Developer Mode: it is restarting
let lastStep = null;
let driverAsked = false;
let keepCable = false;
let wifiSince = 0; // when the Wi-Fi step began (for the "can't find it" hints)

const demo = new URLSearchParams(location.search).get("demo"); // ?demo=trust: a drawn state, for design checks

async function poll() {
  try {
    last = demo ? demoState(demo) : await (await fetch("/api/widget/setup-state", { method: "POST", body: "{}" })).json();
    render(last);
  } catch (_) {
    show({ step: null, title: "Ledge isn't running", body: "<p>Start Ledge from the Start menu, then come back to this window.</p>" });
  }
  if (!demo) setTimeout(poll, 1000);
}

function post(path) {
  return fetch(path, { method: "POST", body: "{}" }).catch(() => {});
}

// --- which step, from what the host sees ---------------------------------------------------------
function stepOf(s) {
  const d = s.device;
  if (!s.driver.ready && !s.paired) return "driver";
  if (!d) return restarting ? "devmode" : "connect";
  if (!d.supported) return "connect";
  if (d.cable && !d.checked) return "connect";
  if (!d.trusted) return "trust";
  if (!d.devmode) return "devmode";
  if (!(d.wifiPaired && d.onNetwork)) return "wifi";
  // linked over Wi-Fi and seen there: set up (the picture itself waits while the widget is tucked)
  if (d.cable && !keepCable) return "unplug";
  return "done";
}

function render(s) {
  const d = s.device;
  if (d && d.cable && lastStep === "devmode") restarting = false;
  if (!d && lastStep === "devmode") restarting = true;
  const step = stepOf(s);
  if (step === "wifi" && lastStep !== "wifi") wifiSince = performance.now();
  if (step !== "devmode") restarting = false;
  lastStep = step;

  const it = d && d.kind === "ipad" ? "iPad" : d ? "iPhone" : "iPhone or iPad";
  const one = d && d.kind === "ipad" ? "iPad" : "iPhone";
  const os = d && d.kind === "ipad" ? "iPadOS" : "iOS";

  // the rail
  const at = ORDER.indexOf(step);
  for (const li of document.querySelectorAll("#steps li")) {
    const i = ORDER.indexOf(li.dataset.step);
    li.dataset.state = step === "done" || i < at ? "done" : i === at ? (d && !d.supported && step === "connect" ? "blocked" : "now") : "";
    li.toggleAttribute("aria-current", i === at);
  }
  const card = $("deviceCard");
  card.hidden = !d || !d.model;
  if (d && d.model) {
    $("dcModel").textContent = d.model;
    $("dcVer").textContent = d.version ? `${os} ${d.version}` : "";
  }
  device.dataset.kind = d ? d.kind || "iphone" : "iphone";

  const V = {
    driver: () => ({
      title: "Windows needs Apple's driver first",
      body: `<p>It lets this computer talk to your ${it}. It comes with iTunes, and Ledge can install it for you. Windows asks for permission once.</p>`,
      actions: driverAsked
        ? `<span class="wait">Installing. This takes a few minutes.</span>`
        : `<button class="primary" data-do="driver">Install the driver</button>`,
      aside: "Already have iTunes or Apple Devices? Quit Ledge and start it again.",
      screen: "off",
      cable: "none",
    }),
    connect: () =>
      d && !d.supported
        ? {
            title: `This ${one} needs ${os} ${s.minMajor}`,
            body: `<p>It has ${os} ${d.version}. Update it, then connect it again:</p><p><span class="path">Settings → General → Software Update</span></p>`,
            screen: "off",
            cable: "in",
          }
        : d && d.cable
          ? { title: `Found your ${one}`, body: `<p class="quiet">Checking it…</p>`, actions: `<span class="wait">Reading ${d.model || "the device"}</span>`, screen: "off", cable: "in" }
          : {
              title: `Connect your ${it} with a cable`,
              body: `<p>Use a USB cable this one time. After setup, Ledge works over Wi‑Fi and you won't need it again.</p>`,
              actions: `<span class="wait">Waiting for a device</span>`,
              screen: "off",
              cable: "hint",
            },
    trust: () => ({
      title: `Unlock your ${one} and tap Trust`,
      body: `<p>Your ${one} asks whether to trust this computer. Tap <b>Trust</b>, then enter your passcode.</p><p class="quiet">Don't see the question? Unplug the cable, unlock the ${one} and plug it back in.</p>`,
      actions: `<span class="wait">Waiting for Trust</span>`,
      screen: "trust",
      cable: "in",
    }),
    devmode: () => ({
      title: restarting ? `Your ${one} is restarting` : "Turn on Developer Mode",
      body: restarting
        ? `<p>When it's back, unlock it and tap <b>Turn On</b>, then enter your passcode. Keep the cable in.</p>`
        : `<p>It's how your ${one} lets Ledge show its screen. Ledge has already added the switch for you:</p>
           <ol class="how">
             <li class="now">Open <span class="path">Settings → Privacy &amp; Security</span>.</li>
             <li>At the bottom, tap <b>Developer Mode</b> and turn it on.</li>
             <li>Tap <b>Restart</b>. When your ${one} is back, unlock it, tap <b>Turn On</b> and enter your passcode.</li>
           </ol>`,
      actions: `<span class="wait">${restarting ? `Waiting for your ${one}` : "Waiting for Developer Mode"}</span>`,
      screen: restarting ? "off" : "devmode",
      cable: "in",
    }),
    wifi: () => {
      const slow = performance.now() - wifiSince > 30000;
      const pub = s.publicNetwork && s.publicNetwork.length ? s.publicNetwork[0] : null;
      return {
        title: "Linking over Wi‑Fi",
        body: slow
          ? `<p>Ledge can't see your ${one} on the network yet. Check that:</p>
             <ol class="how">
               <li>Your ${one} and this computer are on the same Wi‑Fi (not a guest network).</li>
               <li>A VPN on this computer is off, or lets local devices through.</li>
               ${pub ? `<li class="note-warn">Windows treats “${esc(pub)}” as a public network and hides devices on it. Open <span class="path">Settings → Network &amp; internet</span> and set it to Private.</li>` : ""}
             </ol>`
          : `<p>Keep the cable in for a few more seconds while Ledge pairs with your ${one} for Wi‑Fi.</p>`,
        actions: `<span class="wait">Pairing</span>`,
        screen: "wifi",
        cable: d && d.cable ? "in" : "none",
      };
    },
    unplug: () =>
      d && d.cable
        ? {
            title: "Now unplug the cable",
            body: `<p>Your ${one} connects over Wi‑Fi from here on. Its screen appears on your desktop in a moment.</p>`,
            actions: `<button class="link" data-do="keep">Keep using the cable</button>`,
            screen: "wifi",
            cable: "out",
          }
        : {
            title: `Bringing up your ${one}`,
            body: `<p>Unlock it if the screen is dark. The picture comes over Wi‑Fi.</p>`,
            actions: `<span class="wait">Starting the picture</span>`,
            screen: "wifi",
            cable: "none",
          },
    done: () => ({
      title: `Your ${d.model || one} is on your desktop`,
      body: `<ol class="how">
               <li>Its sound plays on this computer too. Turn the ${one}'s own volume all the way down to hear it only here; mute it on the computer from the right‑click menu.</li>
               <li>Keep it on a charger. Showing its screen uses battery.</li>
               <li>Set <span class="path">Settings → Display &amp; Brightness → Auto‑Lock</span> to 5 minutes or longer. The picture pauses while it's locked.</li>
               <li>Right‑click the ${one} on your desktop for more, like switching devices.</li>
             </ol>`,
      actions: `<button class="primary" data-do="finish">Done</button>`,
      screen: "lit",
      cable: "none",
    }),
  };
  const view = V[step]();
  view.step = step;
  show(view);
}

function show(v) {
  $("eyebrow").textContent = v.step && v.step !== "done" ? `Step ${ORDER.indexOf(v.step) + 1} of ${ORDER.length}` : v.step === "done" ? "All set" : "";
  setHTML("title", esc(v.title));
  setHTML("body", v.body || "");
  setHTML("actions", v.actions || "");
  $("aside").textContent = v.aside || "";
  paintDevice(v.screen || "off", v.cable || "none");
}

// only touch the page when something changed, so focus and hover survive the polling
function setHTML(id, html) {
  const el = $(id);
  if (el.dataset.html !== html) {
    el.innerHTML = html;
    el.dataset.html = html;
  }
}

function esc(t) {
  return String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

// --- the drawn device ---------------------------------------------------------------------------
const SCREENS = {
  off: "",
  trust: `<div class="ios blur"><div class="alert"><h4>Trust This Computer?</h4><p>Your settings and data will be accessible from this computer when connected.</p><div class="btns"><span class="tap">Trust</span><span>Don't Trust</span></div></div></div>`,
  devmode: `<div class="settings"><h4>Privacy &amp; Security</h4><div class="group">
      <div class="row dim"><span>Location Services</span><span class="chev">›</span></div>
      <div class="row dim"><span>Tracking</span><span class="chev">›</span></div>
      <div class="row dim"><span>Safety Check</span><span class="chev">›</span></div>
    </div><div class="group" style="margin-top:12px">
      <div class="row tap"><span>Developer Mode</span><span class="toggle on"></span></div>
    </div></div>`,
  wifi: `<div class="glyph"><svg viewBox="0 0 100 80"><path class="arc on" d="M10 34 A56 56 0 0 1 90 34"/><path class="arc on" d="M24 48 A36 36 0 0 1 76 48"/><path class="arc on" d="M38 62 A16 16 0 0 1 62 62"/><circle class="dot" cx="50" cy="72" r="6"/></svg></div>`,
  lit: `<div class="lit-word">Ledge</div>`,
};

function paintDevice(screenKind, cable) {
  device.dataset.screen = screenKind;
  device.dataset.cable = cable;
  const html = SCREENS[screenKind] || "";
  if (screen.dataset.kind !== screenKind) {
    screen.innerHTML = html;
    screen.dataset.kind = screenKind;
  }
}

// --- buttons --------------------------------------------------------------------------------------
document.addEventListener("click", async (e) => {
  const what = e.target.closest("[data-do]")?.dataset.do;
  if (what === "driver") {
    driverAsked = true;
    if (last) render(last);
    await post("/api/widget/setup-driver");
  } else if (what === "keep") {
    keepCable = true;
    if (last) render(last);
  } else if (what === "finish") {
    await post("/api/widget/setup-done"); // also slides the widget out
    window.close();
  }
});

// --- drawn states for design checks (?demo=step) -------------------------------------------------
function demoState(step) {
  const base = {
    driver: { ready: true },
    minMajor: 27,
    paired: 0,
    stage: null,
    screen: { phase: "idle", transport: "wifi", udid: null },
    publicNetwork: [],
    done: false,
  };
  const ipad = step.endsWith("-ipad");
  const name = step.replace(/-ipad$/, "");
  const dev = {
    udid: "demo",
    cable: true,
    checked: true,
    kind: ipad ? "ipad" : "iphone",
    model: ipad ? "iPad Pro 11-inch (3rd gen)" : "iPhone 13 Pro",
    version: "27.0",
    supported: true,
    trusted: true,
    devmode: true,
    wifiPaired: false,
    onNetwork: false,
  };
  switch (name) {
    case "driver":
      return { ...base, driver: { ready: false } };
    case "connect":
      return { ...base, device: null };
    case "old":
      return { ...base, device: { ...dev, version: "26.4", supported: false } };
    case "trust":
      return { ...base, device: { ...dev, trusted: false, devmode: false } };
    case "devmode":
      return { ...base, device: { ...dev, devmode: false } };
    case "wifi":
      return { ...base, device: dev };
    case "unplug":
      return { ...base, device: { ...dev, wifiPaired: true, onNetwork: true } };
    default:
      return { ...base, paired: 1, device: { ...dev, cable: false, wifiPaired: true, onNetwork: true }, screen: { phase: "running", transport: "wifi", udid: "demo" } };
  }
}

poll();
