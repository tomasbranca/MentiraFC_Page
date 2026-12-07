(function () {
  var guardKey = "mentira-fc:lazy-reload";

  function showFailure() {
    var recovery = document.getElementById("startup-recovery");
    if (recovery && !recovery.hidden) recovery.setAttribute("data-failed", "");
  }

  // Keep the HTML deadline independent of this script or browser animation settings.
  window.setTimeout(showFailure, 15000);
  window.addEventListener("error", function (event) {
    var recovery = document.getElementById("startup-recovery");
    if (!recovery || recovery.hidden) return;

    var target = event.target;
    var failedModule = target && target.tagName === "SCRIPT" && target.type === "module";
    if (!failedModule && target !== window) return;
    if (failedModule && window.navigator.onLine !== false) {
      try {
        if (window.sessionStorage.getItem(guardKey) !== "1") {
          window.sessionStorage.setItem(guardKey, "1");
          window.location.reload();
          return;
        }
      // eslint-disable-next-line no-unused-vars -- The recovery script also parses before ES2019.
      } catch (error) {
        // The link in the HTML remains usable when browser storage is denied.
      }
    }

    showFailure();
  }, true);

  function bindRetry() {
    var link = document.getElementById("startup-retry");
    if (link) link.addEventListener("click", function (event) {
      event.preventDefault();
      window.location.reload();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindRetry);
  } else {
    bindRetry();
  }
})();
