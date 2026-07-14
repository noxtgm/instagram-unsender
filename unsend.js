window.STOP = false;
window.SENDER = null;

function delay(ms) {
  return new Promise(function (r) {
    setTimeout(r, ms);
  });
}

function findPane() {
  var best = null;
  var all = document.querySelectorAll("*");
  for (var i = 0; i < all.length; i++) {
    var e = all[i];
    if (
      e.clientHeight > 100 &&
      e.scrollHeight > e.clientHeight + 30 &&
      getComputedStyle(e).overflowY === "scroll"
    ) {
      if (!best || e.scrollHeight > best.scrollHeight) best = e;
    }
  }
  return best;
}

function isRightAligned(row, pane) {
  var pr = pane.getBoundingClientRect();
  var paneCenter = pr.left + pr.width / 2;
  var content = row.querySelectorAll('[dir="auto"], img, video, svg');
  var minLeft = Infinity;
  for (var i = 0; i < content.length; i++) {
    var cr = content[i].getBoundingClientRect();
    if (cr.width < 5 || cr.height < 5) continue;
    if (cr.left < pr.left - 20 || cr.right > pr.right + 20) continue;
    if (cr.left < minLeft) minLeft = cr.left;
  }
  if (minLeft === Infinity) {
    var rr = row.getBoundingClientRect();
    return rr.left + rr.width / 2 > paneCenter + 20;
  }
  return minLeft > paneCenter;
}

function getVisibleRows(pane, onlyRight) {
  var out = [];
  var groups = pane.querySelectorAll('div[role="group"][tabindex="-1"]');
  var pr = pane.getBoundingClientRect();
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    var r = g.getBoundingClientRect();
    if (r.width < 50 || r.height < 10) continue;
    if (r.bottom < pr.top || r.top > pr.bottom) continue;
    if (onlyRight && !isRightAligned(g, pane)) continue;
    out.push(g);
  }
  return out;
}

function findVisibleByText(text) {
  var rx = new RegExp("^\\s*" + text + "\\s*$", "i");
  var all = document.querySelectorAll("div, span, button");
  for (var i = 0; i < all.length; i++) {
    var e = all[i];
    if (e.children.length === 0 && rx.test(e.textContent || "")) {
      var r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return e;
    }
  }
  return null;
}

function findClickableForText(text) {
  var leaf = findVisibleByText(text);
  if (!leaf) return null;
  var p = leaf;
  for (var i = 0; i < 6 && p; i++) {
    if (
      p.getAttribute("role") === "menuitem" ||
      p.getAttribute("role") === "button" ||
      p.tagName === "BUTTON"
    )
      return p;
    p = p.parentElement;
  }
  return leaf;
}

async function hover(row) {
  var r = row.getBoundingClientRect();
  var x = r.left + r.width - 10;
  var y = r.top + r.height / 2;
  ["mouseover", "mouseenter", "mousemove"].forEach(function (type) {
    row.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
      }),
    );
  });
  await delay(120);
}

async function unhover(row) {
  ["mouseout", "mouseleave"].forEach(function (type) {
    row.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, view: window }),
    );
  });
}

function closeAnyMenu() {
  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true,
    }),
  );
  document.dispatchEvent(
    new KeyboardEvent("keyup", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true,
    }),
  );
}

async function unsendRow(row) {
  await hover(row);
  var moreSvg = row.querySelector('svg[aria-label^="See more options"]');
  if (!moreSvg) {
    await unhover(row);
    return "skip-no-more";
  }
  var aria = moreSvg.getAttribute("aria-label") || "";
  var m = aria.match(/for message from (.+?)$/i);
  var sender = m ? m[1].trim() : null;
  if (window.SENDER && sender && sender !== window.SENDER) {
    await unhover(row);
    return "skip-received";
  }
  var moreBtn = moreSvg.closest('div[role="button"]') || moreSvg.parentElement;
  moreBtn.click();
  await delay(350);
  var unsendItem = findClickableForText("Unsend");
  if (!unsendItem) {
    closeAnyMenu();
    await delay(150);
    document.body.click();
    await delay(100);
    return "skip-no-unsend-item";
  }
  unsendItem.click();
  await delay(350);
  var confirm = null;
  var dialogs = document.querySelectorAll('[role="dialog"]');
  for (var d = 0; d < dialogs.length && !confirm; d++) {
    var btns = dialogs[d].querySelectorAll('div[role="button"], button');
    for (var b = 0; b < btns.length; b++) {
      if (/^\s*unsend\s*$/i.test(btns[b].textContent || "")) {
        confirm = btns[b];
        break;
      }
    }
  }
  if (!confirm) confirm = findClickableForText("Unsend");
  if (!confirm) return "fail-no-confirm";
  confirm.click();
  await delay(400);
  if (sender && !window.SENDER) {
    window.SENDER = sender;
    console.log("Learned sender:", sender);
  }
  return "ok";
}

async function scrollUpChunk(pane) {
  var topBefore = pane.scrollTop;
  var heightBefore = pane.scrollHeight;
  var step = Math.max(200, Math.floor(pane.clientHeight * 0.7));
  pane.scrollBy(0, -step);
  await delay(600);
  if (pane.scrollTop < topBefore - 10) return "moved";
  await delay(600);
  if (pane.scrollHeight > heightBefore + 10) return "loaded";
  if (pane.scrollTop <= 2) return "top";
  pane.scrollTo(0, 0);
  await delay(900);
  if (pane.scrollHeight > heightBefore + 10) return "loaded";
  return "top";
}

async function run() {
  var pane = findPane();
  if (!pane) {
    console.error(
      "Could not find message pane. Open a DM thread and try again.",
    );
    return;
  }
  console.log(
    "Pane found. scrollTop=",
    pane.scrollTop,
    "scrollHeight=",
    pane.scrollHeight,
  );
  console.log("Starting. Set STOP=true in console to abort.");
  var emptyPasses = 0;
  var stuckOk = 0;
  while (!window.STOP) {
    var rows = getVisibleRows(pane, true);
    var allRows = null;
    if (rows.length === 0 && !window.SENDER) {
      allRows = getVisibleRows(pane, false);
      rows = allRows;
    }
    var mine = 0,
      theirs = 0;
    for (var k = 0; k < rows.length; k++) {
      var moreSvg = rows[k].querySelector(
        'svg[aria-label^="See more options"]',
      );
      if (!moreSvg) continue;
      var aria = moreSvg.getAttribute("aria-label") || "";
      var m = aria.match(/for message from (.+?)$/i);
      var sender = m ? m[1].trim() : null;
      if (window.SENDER && sender === window.SENDER) mine++;
      else if (window.SENDER) theirs++;
    }
    console.log(
      "pass: rows=",
      rows.length,
      "mine=",
      mine,
      "theirs=",
      theirs,
      "scrollTop=",
      pane.scrollTop,
    );
    var heightBefore = pane.scrollHeight;
    var acted = 0;
    for (var i = rows.length - 1; i >= 0 && !window.STOP; i--) {
      var result;
      try {
        result = await unsendRow(rows[i]);
      } catch (err) {
        console.warn(i, "unsendRow threw, continuing:", err);
        closeAnyMenu();
        await delay(200);
        continue;
      }
      if (result === "ok" || result === "fail-no-confirm")
        console.log(i, result);
      else if (result !== "skip-received" && result !== "skip-no-more")
        console.log(i, result);
      if (result === "ok") {
        acted++;
        break;
      }
    }
    if (acted === 0) {
      emptyPasses++;
      stuckOk = 0;
      var status = await scrollUpChunk(pane);
      console.log("scroll-up:", status);
      if (status === "top" && emptyPasses >= 3) {
        console.log("At top, nothing more to unsend. Done.");
        break;
      }
    } else {
      emptyPasses = 0;
      if (pane.scrollHeight >= heightBefore) {
        stuckOk++;
        if (stuckOk >= 3) {
          console.warn(
            "Reported success but the thread stopped shrinking; stopping to avoid an infinite loop.",
          );
          break;
        }
      } else {
        stuckOk = 0;
      }
    }
  }
  console.log("Finished.");
}

run();
