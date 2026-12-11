(function () {
  "use strict";
  var root = document.documentElement;
  root.classList.add("js");

  // Photograph reveals: once, when a print enters the viewport.
  var reveals = document.querySelectorAll("[data-reveal]");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!("IntersectionObserver" in window) || reduce) {
    reveals.forEach(function (el) { el.classList.add("is-in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  }

  // Open the privacy note when something links to it.
  var privacy = document.getElementById("privacy");
  function openPrivacy() { if (location.hash === "#privacy" && privacy) privacy.open = true; }
  window.addEventListener("hashchange", openPrivacy);
  openPrivacy();
  document.querySelectorAll('a[href="#privacy"]').forEach(function (a) {
    a.addEventListener("click", function () { if (privacy) privacy.open = true; });
  });

  // Signup form
  var form = document.querySelector("[data-form]");
  if (!form) return;
  var email = form.querySelector("#email");
  var errorEl = form.querySelector("[data-error]");
  var statusEl = form.querySelector("[data-status]");
  var button = form.querySelector("button[type=submit]");
  var label = form.querySelector(".form__submit-label");
  var started = form.querySelector("[data-started]");
  if (started) started.value = String(Date.now());

  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
    email.setAttribute("aria-invalid", "true");
  }
  function clearError() {
    errorEl.textContent = "";
    errorEl.hidden = true;
    email.removeAttribute("aria-invalid");
  }
  email.addEventListener("input", function () { if (!errorEl.hidden) clearError(); });

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    clearError();
    statusEl.textContent = "";
    var value = email.value.trim();
    if (!value) { showError("Please enter your email address."); email.focus(); return; }
    if (value.length > 254 || !EMAIL.test(value)) { showError("That doesn’t look like a complete email address."); email.focus(); return; }

    var data = new URLSearchParams(new FormData(form));
    button.disabled = true;
    label.textContent = "Sending…";

    fetch(form.action, {
      method: "POST",
      headers: { "Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: data.toString()
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) { return { ok: res.ok, status: res.status, body: body }; });
      })
      .then(function (r) {
        if (r.ok && r.body.ok) {
          form.classList.add("is-done");
          statusEl.innerHTML = "";
          var tag = document.createElement("span");
          tag.className = "mono";
          tag.textContent = "You’re in";
          var p = document.createElement("p");
          p.textContent = "Thank you. We’ll be in touch with what’s next.";
          statusEl.appendChild(tag);
          statusEl.appendChild(p);
          statusEl.setAttribute("tabindex", "-1");
          statusEl.focus({ preventScroll: true });
          return;
        }
        if (r.body && r.body.field === "email") { showError(r.body.message || "Please check your email address."); email.focus(); return; }
        var msg = (r.body && r.body.message) || "Something went wrong on our side. Please try again in a moment.";
        showError(msg);
      })
      .catch(function () {
        showError("We couldn’t reach the server. Check your connection and try again.");
      })
      .finally(function () {
        button.disabled = false;
        label.textContent = "Count me in";
      });
  });
})();

// Founder story: expands in place. Without JavaScript the full story is simply shown.
(function () {
  "use strict";
  var story = document.querySelector("[data-story]");
  var toggle = document.querySelector("[data-story-toggle]");
  var closeBtn = document.querySelector("[data-story-close]");
  if (!story || !toggle) return;
  var label = toggle.querySelector("[data-story-label]");
  var arrow = toggle.querySelector("[data-story-arrow]");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var founder = story.closest(".founder");
  function set(open, opts) {
    opts = opts || {};
    story.hidden = !open;
    if (founder) founder.classList.toggle("is-reading", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    label.textContent = open ? "Close the full story" : "Read the full story";
    arrow.textContent = open ? "↑" : "↓";
    story.classList.remove("is-opening");
    if (open && opts.focus) {
      void story.offsetWidth;
      story.classList.add("is-opening");
      story.focus({ preventScroll: true });
      story.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
    if (!open && opts.returnFocus) {
      toggle.focus({ preventScroll: true });
      toggle.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    }
  }

  toggle.hidden = false;
  if (closeBtn) closeBtn.hidden = false;
  set(location.hash === "#story");
  // Collapsing the story moves everything below it, so re-align any other deep link (e.g. #founders-note).
  if (location.hash && location.hash !== "#story") {
    var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) requestAnimationFrame(function () { target.scrollIntoView({ behavior: "auto", block: "start" }); });
  }

  toggle.addEventListener("click", function () {
    var open = toggle.getAttribute("aria-expanded") !== "true";
    set(open, { focus: open, returnFocus: !open });
  });
  if (closeBtn) closeBtn.addEventListener("click", function () { set(false, { returnFocus: true }); });
  window.addEventListener("hashchange", function () { if (location.hash === "#story") set(true, { focus: true }); });
})();
