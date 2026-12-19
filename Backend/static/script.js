let loginMode = "guest";
let userEmail = null;
let userUserId = null;  // User ID string (A1, C2...) for chat naming (A1.1, A1.2)
let userIsAdmin = false;
var SUPER_ADMIN_EMAIL = "parshant786yadav@gmail.com";
function isSuperAdmin() {
    return !!(userEmail && (userEmail + "").trim().toLowerCase() === SUPER_ADMIN_EMAIL);
}
let dbData = null;  // admin database view data
let chats = [];
/** @type {Record<string, number>} maps chat name -> server chat id (for API keys) */
let chatIdByName = {};
let cachedApiKeys = [];
let currentChat = null;
let globalDocuments = [];
let chatDocuments = {};
let companyDocuments = [];  // HR company docs (same-domain users access via chat only)
var API_BASE = (window.location.protocol === "http:" || window.location.protocol === "https:") ? "" : "http://localhost:8000";

/** Bot avatar — bump BOT_AVATAR_REVISION when you replace Backend/static/bot-avatar.png (avoids stale browser cache). */
var BOT_AVATAR_REVISION = "4";
var BOT_AVATAR_URL = API_BASE + "/static/bot-avatar.png?v=" + BOT_AVATAR_REVISION;

/* ---------------- LOADERS ---------------- */
function showChatListLoader() {
    var chatList = document.getElementById("chatList");
    if (!chatList) return;
    var widths = ["76%", "62%", "84%", "56%", "70%"];
    var html = "";
    for (var i = 0; i < widths.length; i++) {
        html +=
            '<li class="chat-list-skeleton-item" aria-hidden="true">' +
                '<span class="chat-list-skeleton-icon"></span>' +
                '<span class="chat-list-skeleton-line" style="width:' + widths[i] + '"></span>' +
            "</li>";
    }
    chatList.innerHTML = html;
}

function showChatAreaLoader() {
    var chatArea = document.getElementById("chatArea");
    if (chatArea) chatArea.innerHTML = '<div class="chat-area-loading"><span class="chat-loader-dot"></span><span class="chat-loader-dot"></span><span class="chat-loader-dot"></span></div>';
}

function hideChatAreaLoader() {
    var chatArea = document.getElementById("chatArea");
    if (chatArea) chatArea.innerHTML = "";
}

function prefersReducedMotion() {
    try {
        return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {
        return false;
    }
}

function scrollChatToBottomSmooth() {
    var el = document.getElementById("chatArea");
    if (!el) return;
    if (prefersReducedMotion()) {
        el.scrollTop = el.scrollHeight;
        return;
    }
    try {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } catch (e) {
        el.scrollTop = el.scrollHeight;
    }
}

/* ---------------- TOASTS & CONFIRM (in-app; no browser alert/confirm) ---------------- */
var TOAST_ICONS = {
    success: "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M20 6L9 17l-5-5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>",
    error: "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M15 9l-6 6M9 9l6 6\" stroke-linecap=\"round\"/></svg>",
    warning: "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M12 9v4M12 17h.01\" stroke-linecap=\"round\"/><path d=\"M10.3 3.2L1.8 18.5c-.5 1 .1 2.2 1.2 2.2h18c1.1 0 1.7-1.2 1.2-2.2L13.7 3.2c-.5-1-1.1-1-1.4-1s-.9 0-1.4 1z\" stroke-linejoin=\"round\"/></svg>",
    info: "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4M12 8h.01\" stroke-linecap=\"round\"/></svg>"
};

var TOAST_SPINNER_SVG = "<svg class=\"toast-spinner\" viewBox=\"0 0 24 24\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9.5\" stroke=\"currentColor\" stroke-width=\"2.25\" stroke-linecap=\"round\" stroke-dasharray=\"14 50\"/></svg>";

function toast(message, type, opts) {
    type = type || "info";
    opts = opts || {};
    var container = document.getElementById("toastContainer");
    if (!container || message == null || message === "") return null;
    var el = document.createElement("div");
    el.className = "toast toast--" + type;
    el.setAttribute("role", "status");
    var iconEl = document.createElement("span");
    if (type === "loading") {
        iconEl.className = "toast-icon toast-icon--spinner";
        iconEl.innerHTML = TOAST_SPINNER_SVG;
    } else {
        iconEl.className = "toast-icon";
        iconEl.innerHTML = TOAST_ICONS[type] || TOAST_ICONS.info;
    }
    var msgEl = document.createElement("span");
    msgEl.className = "toast-message";
    msgEl.textContent = String(message);
    var dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "toast-dismiss";
    dismiss.setAttribute("aria-label", "Dismiss");
    dismiss.innerHTML = "&times;";
    el.appendChild(iconEl);
    el.appendChild(msgEl);
    el.appendChild(dismiss);
    container.appendChild(el);
    requestAnimationFrame(function () { el.classList.add("toast--visible"); });
    var duration;
    if (opts.persistent) {
        duration = null;
    } else if (opts.duration != null) {
        duration = opts.duration;
    } else if (type === "loading") {
        duration = null;
    } else {
        duration = type === "error" ? 6500 : 5000;
    }
    var timer = null;
    if (duration != null && duration > 0) {
        timer = setTimeout(function () { removeToast(el); }, duration);
    }
    dismiss.onclick = function () {
        if (timer) clearTimeout(timer);
        removeToast(el);
    };
    return el;
}

function removeToast(el) {
    if (!el || !el.parentNode) return;
    el.classList.remove("toast--visible");
    el.classList.add("toast--out");
    var ms = prefersReducedMotion() ? 0 : 280;
    setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
    }, ms);
}

function confirmDialog(message, opts) {
    opts = opts || {};
    var confirmLabel = opts.confirmLabel || "Confirm";
    var cancelLabel = opts.cancelLabel || "Cancel";
    var danger = !!opts.danger;
    return new Promise(function (resolve) {
        var overlay = document.getElementById("confirmDialog");
        if (!overlay) {
            resolve(false);
            return;
        }
        var msgEl = document.getElementById("confirmDialogMessage");
        var okBtn = document.getElementById("confirmDialogOk");
        var cancelBtn = document.getElementById("confirmDialogCancel");
        var backdrop = overlay.querySelector(".confirm-dialog-backdrop");
        if (!msgEl || !okBtn || !cancelBtn || !backdrop) {
            resolve(false);
            return;
        }
        msgEl.textContent = String(message);
        okBtn.textContent = confirmLabel;
        cancelBtn.textContent = cancelLabel;
        okBtn.classList.remove("confirm-dialog-btn--primary", "confirm-dialog-btn--danger");
        if (danger) {
            okBtn.classList.add("confirm-dialog-btn--danger");
        } else {
            okBtn.classList.add("confirm-dialog-btn--primary");
        }
        var finished = false;
        function end(val) {
            if (finished) return;
            finished = true;
            overlay.classList.add("hidden");
            overlay.setAttribute("aria-hidden", "true");
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = "";
            okBtn.onclick = null;
            cancelBtn.onclick = null;
            backdrop.onclick = null;
            resolve(val);
        }
        function onKey(e) {
            if (e.key === "Escape") end(false);
        }
        okBtn.onclick = function () { end(true); };
        cancelBtn.onclick = function () { end(false); };
        backdrop.onclick = function () { end(false); };
        document.addEventListener("keydown", onKey);
        document.body.style.overflow = "hidden";
        overlay.classList.remove("hidden");
        overlay.setAttribute("aria-hidden", "false");
    });
}

/* ---------------- PROFILE DROPDOWN ---------------- */

function toggleProfileDropdown(event) {
    if (event) event.stopPropagation();
    var box = document.getElementById("profileBox");
    if (!box) return;
    box.classList.toggle("open");
    var trigger = document.getElementById("profileTrigger");
    if (trigger) trigger.setAttribute("aria-expanded", box.classList.contains("open"));
    if (box.classList.contains("open")) {
        document.addEventListener("click", closeProfileDropdownOnClickOutside);
    } else {
        document.removeEventListener("click", closeProfileDropdownOnClickOutside);
    }
}

function closeProfileDropdownOnClickOutside(e) {
    var box = document.getElementById("profileBox");
    var trigger = document.getElementById("profileTrigger");
    if (box && trigger && !box.contains(e.target)) {
        closeProfileDropdown();
    }
}

function closeProfileDropdown() {
    var box = document.getElementById("profileBox");
    if (box) {
        box.classList.remove("open");
        document.removeEventListener("click", closeProfileDropdownOnClickOutside);
    }
    var trigger = document.getElementById("profileTrigger");
    if (trigger) trigger.setAttribute("aria-expanded", "false");
}

/* ---------------- SIDEBAR TOGGLE (DESKTOP + MOBILE) ---------------- */

var SIDEBAR_COLLAPSED_LS = "documind_sidebar_collapsed";

function toggleSidebar() {
    var layout = document.getElementById("layout");
    if (!layout) return;
    if (window.innerWidth <= 768) {
        layout.classList.toggle("sidebar-open");
        return;
    }
    var collapsed = layout.classList.toggle("sidebar-collapsed");
    try {
        localStorage.setItem(SIDEBAR_COLLAPSED_LS, collapsed ? "1" : "0");
    } catch (e) {}
}

function closeSidebar() {
    var layout = document.getElementById("layout");
    if (layout) layout.classList.remove("sidebar-open");
}

(function setupSidebarOverlayAndShortcut() {
    var overlay = document.getElementById("sidebarOverlay");
    if (overlay) overlay.addEventListener("click", closeSidebar);

    try {
        if (window.innerWidth > 768 && localStorage.getItem(SIDEBAR_COLLAPSED_LS) === "1") {
            var layout = document.getElementById("layout");
            if (layout) layout.classList.add("sidebar-collapsed");
        }
    } catch (e) {}

    document.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && String(e.key || "").toLowerCase() === "s") {
            e.preventDefault();
            toggleSidebar();
        }
    });
})();

/* ================= PROFILE (display name + photo, server-backed) ================= */

var _profileCache = { email: null, display_name: null, profile_photo: null };
var DEFAULT_AVATAR_URL = "https://api.dicebear.com/7.x/avataaars/svg?seed=default";
var PROFILE_LS_PREFIX = "documind_profile_v1_";

/** Default display name = first part of the user's email. */
function _defaultDisplayNameFromEmail(email) {
    if (!email) return "User";
    var local = String(email).split("@")[0] || "";
    return local.trim() || "User";
}

/** Save profile to localStorage so a refresh can show it instantly (no flash to old name). */
function _saveProfileToLocalStorage(profile) {
    if (!profile || !profile.email) return;
    try {
        var key = PROFILE_LS_PREFIX + String(profile.email).toLowerCase();
        localStorage.setItem(key, JSON.stringify({
            email: profile.email,
            display_name: profile.display_name || null,
            profile_photo: profile.profile_photo || null,
            ts: Date.now()
        }));
    } catch (e) { /* quota/private-mode: ignore */ }
}

/** Read cached profile for an email, returns null if not cached. */
function _readCachedProfile(email) {
    if (!email) return null;
    try {
        var key = PROFILE_LS_PREFIX + String(email).toLowerCase();
        var raw = localStorage.getItem(key);
        if (!raw) return null;
        var obj = JSON.parse(raw);
        if (!obj || !obj.email) return null;
        return obj;
    } catch (e) { return null; }
}

function _clearCachedProfile(email) {
    if (!email) return;
    try { localStorage.removeItem(PROFILE_LS_PREFIX + String(email).toLowerCase()); } catch (e) {}
}

/** Apply profile (name + photo) to the sidebar trigger and modal. */
function applyProfileToUI(profile, opts) {
    opts = opts || {};
    var p = profile || {};
    var email = p.email || userEmail || "";
    var name = (p.display_name || "").trim() || _defaultDisplayNameFromEmail(email);
    var photo = p.profile_photo || "";

    _profileCache = { email: email, display_name: name, profile_photo: photo || null };

    if (opts.persist !== false && email) {
        _saveProfileToLocalStorage(_profileCache);
    }

    var nameEl = document.getElementById("profileName");
    if (nameEl) {
        nameEl.textContent = name;
        nameEl.title = email;
    }
    var sidebarImg = document.getElementById("profilePhoto");
    if (sidebarImg) sidebarImg.src = photo || DEFAULT_AVATAR_URL;

    var modalImg = document.getElementById("profileModalPhoto");
    if (modalImg) modalImg.src = photo || DEFAULT_AVATAR_URL;
    var modalNameDisplay = document.getElementById("profileModalNameDisplay");
    if (modalNameDisplay) modalNameDisplay.textContent = name;
    var modalEmailEl = document.getElementById("profileModalEmail");
    if (modalEmailEl) modalEmailEl.value = email;
}

/** Apply locally-cached profile for `email` immediately (synchronous, no flash on refresh). */
function applyCachedProfileImmediately(email) {
    if (!email) return false;
    var cached = _readCachedProfile(email);
    if (!cached) return false;
    // Don't re-persist the same value back to localStorage.
    applyProfileToUI(cached, { persist: false });
    return true;
}

/** Pull latest profile from the server (fixes the photo-not-persisting bug). */
async function refreshProfileFromServer() {
    if (!userEmail) return;
    try {
        var res = await fetch(API_BASE + "/api/profile?email=" + encodeURIComponent(userEmail));
        if (!res.ok) {
            // Don't clobber a good cached value with a generic fallback.
            if (!_readCachedProfile(userEmail)) {
                applyProfileToUI({ email: userEmail });
            }
            return;
        }
        var data = await res.json();
        applyProfileToUI(data);
    } catch (e) {
        console.error("Could not load profile", e);
        if (!_readCachedProfile(userEmail)) {
            applyProfileToUI({ email: userEmail });
        }
    }
}

/** Resize/compress an image File to a square JPEG data URL (≤256x256, ~85% quality). */
function _imageFileToCompressedDataUrl(file, maxSize) {
    maxSize = maxSize || 256;
    return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onerror = function () { reject(new Error("Could not read image")); };
        reader.onload = function () {
            var img = new Image();
            img.onerror = function () { reject(new Error("Could not load image")); };
            img.onload = function () {
                var w = img.naturalWidth || img.width;
                var h = img.naturalHeight || img.height;
                if (!w || !h) { reject(new Error("Invalid image")); return; }
                var side = Math.min(w, h);
                var sx = (w - side) / 2;
                var sy = (h - side) / 2;
                var canvas = document.createElement("canvas");
                canvas.width = maxSize;
                canvas.height = maxSize;
                var ctx = canvas.getContext("2d");
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);
                try {
                    var url = canvas.toDataURL("image/jpeg", 0.85);
                    resolve(url);
                } catch (err) { reject(err); }
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

async function _patchProfile(payload) {
    var body = Object.assign({ email: userEmail }, payload || {});
    var res = await fetch(API_BASE + "/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
        var msg = (data && (typeof data.detail === "string" ? data.detail : (data.detail && data.detail.msg))) || "Could not update profile";
        throw new Error(msg);
    }
    return data;
}

/** Open the profile modal and refresh data from server. */
async function openProfileModal() {
    if (!userEmail) {
        toast("Please sign in first.", "info");
        return;
    }
    closeProfileDropdown();
    var modal = document.getElementById("profileModal");
    if (!modal) return;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    cancelEditProfileName();
    applyProfileToUI(_profileCache.email === userEmail ? _profileCache : { email: userEmail });
    refreshProfileFromServer();
}

function closeProfileModal() {
    var modal = document.getElementById("profileModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    cancelEditProfileName();
}

function startEditProfileName() {
    var disp = document.getElementById("profileModalNameDisplay");
    var inp = document.getElementById("profileModalNameInput");
    var saveBtn = document.getElementById("profileModalNameSaveBtn");
    var cancelBtn = document.getElementById("profileModalNameCancelBtn");
    var editBtn = document.getElementById("profileModalNameEditBtn");
    if (!disp || !inp || !saveBtn || !cancelBtn || !editBtn) return;
    inp.value = disp.textContent || "";
    disp.style.display = "none";
    editBtn.style.display = "none";
    inp.style.display = "inline-block";
    saveBtn.style.display = "inline-flex";
    cancelBtn.style.display = "inline-flex";
    inp.focus();
    inp.select();
    inp.onkeydown = function (e) {
        if (e.key === "Enter") { e.preventDefault(); commitEditProfileName(); }
        else if (e.key === "Escape") { e.preventDefault(); cancelEditProfileName(); }
    };
}

function cancelEditProfileName() {
    var disp = document.getElementById("profileModalNameDisplay");
    var inp = document.getElementById("profileModalNameInput");
    var saveBtn = document.getElementById("profileModalNameSaveBtn");
    var cancelBtn = document.getElementById("profileModalNameCancelBtn");
    var editBtn = document.getElementById("profileModalNameEditBtn");
    if (disp) disp.style.display = "";
    if (editBtn) editBtn.style.display = "";
    if (inp) inp.style.display = "none";
    if (saveBtn) saveBtn.style.display = "none";
    if (cancelBtn) cancelBtn.style.display = "none";
}

async function commitEditProfileName() {
    var inp = document.getElementById("profileModalNameInput");
    var saveBtn = document.getElementById("profileModalNameSaveBtn");
    if (!inp) return;
    var newName = (inp.value || "").trim();
    if (!newName) { toast("Name can't be empty.", "warning"); return; }
    if (newName.length > 60) { toast("Name is too long (max 60 chars).", "warning"); return; }
    if (newName === (_profileCache.display_name || "")) {
        cancelEditProfileName();
        return;
    }
    if (saveBtn) saveBtn.disabled = true;
    try {
        var data = await _patchProfile({ display_name: newName });
        applyProfileToUI(data);
        cancelEditProfileName();
        toast("Name updated.", "success");
    } catch (e) {
        toast(e.message || "Could not update name.", "error");
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function onProfilePhotoSelected() {
    var input = document.getElementById("profileModalPhotoInput");
    if (!input || !input.files || !input.files.length) return;
    var file = input.files[0];
    if (!file.type || !/^image\//.test(file.type)) {
        toast("Please choose an image file (JPG, PNG, etc.).", "warning");
        input.value = "";
        return;
    }
    var notice = toast("Uploading photo…", "loading", { persistent: true });
    try {
        var dataUrl = await _imageFileToCompressedDataUrl(file, 256);
        var data = await _patchProfile({ profile_photo: dataUrl });
        if (notice) removeToast(notice);
        applyProfileToUI(data);
        toast("Profile photo updated.", "success");
    } catch (e) {
        if (notice) removeToast(notice);
        toast(e.message || "Could not update photo.", "error");
    } finally {
        input.value = "";
    }
}

/* ---------------- LOGIN POPUP ---------------- */

var loginPopupMode = "personal";  // "personal" or "company"

function openLoginPopup() {
    closeSidebar();
    var popup = document.getElementById("loginPopup");
    if (popup) popup.classList.add("is-open");
    document.body.style.overflow = "hidden";
    showPersonalLogin();
}

function closeLoginPopup() {
    var popup = document.getElementById("loginPopup");
    if (popup) popup.classList.remove("is-open");
    document.body.style.overflow = "";
}

function showLoginStep1() {
    document.getElementById("loginStep1").style.display = "block";
    document.getElementById("loginStep2").style.display = "none";
}

function resetOtpStep() {
    var emailWrap = document.getElementById("loginEmailEntryWrap");
    if (emailWrap) emailWrap.style.display = "block";
    document.getElementById("loginOtpSection").style.display = "none";
    document.getElementById("loginOtpInput").value = "";
    var btn = document.getElementById("loginEmailBtn");
    btn.disabled = false;
    btn.textContent = "Send verification code";
    btn.onclick = doSendOtp;
    var resendLink = document.getElementById("loginResendOtpLink");
    if (resendLink) {
        resendLink.disabled = false;
        resendLink.textContent = "Resend";
    }
}

function showPersonalLogin() {
    loginPopupMode = "personal";
    var step1 = document.getElementById("loginStep1");
    if (step1) step1.style.display = "none";
    document.getElementById("loginStep2").style.display = "block";
    var backBtn = document.getElementById("loginBackToPersonalBtn");
    if (backBtn) backBtn.style.display = "none";
    var companySwitch = document.getElementById("loginCompanySwitchWrap");
    if (companySwitch) companySwitch.style.display = "block";
    var titleEl = document.getElementById("loginStep2Title");
    if (titleEl) titleEl.style.display = "none";
    var hint = document.getElementById("loginStep2Hint");
    if (hint) {
        hint.textContent = "";
        hint.style.display = "none";
    }
    document.getElementById("loginEmailInput").placeholder = "you@example.com";
    document.getElementById("loginEmailInput").value = "";
    resetOtpStep();
    var input = document.getElementById("loginEmailInput");
    input.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); doSendOtp(); } };
    input.focus();
}

function showCompanyLogin() {
    loginPopupMode = "company";
    var step1 = document.getElementById("loginStep1");
    if (step1) step1.style.display = "none";
    document.getElementById("loginStep2").style.display = "block";
    var backBtn = document.getElementById("loginBackToPersonalBtn");
    if (backBtn) backBtn.style.display = "inline-flex";
    var companySwitch = document.getElementById("loginCompanySwitchWrap");
    if (companySwitch) companySwitch.style.display = "none";
    var titleEl = document.getElementById("loginStep2Title");
    if (titleEl) {
        titleEl.textContent = "Company sign in";
        titleEl.style.display = "block";
    }
    var hint = document.getElementById("loginStep2Hint");
    if (hint) {
        hint.textContent = "Use your work email. We’ll send a code to verify your organization.";
        hint.style.display = "block";
    }
    document.getElementById("loginEmailInput").placeholder = "you@company.com";
    document.getElementById("loginEmailInput").value = "";
    resetOtpStep();
    var input = document.getElementById("loginEmailInput");
    input.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); doSendOtp(); } };
    input.focus();
}

function maskEmailAddress(email) {
    var parts = String(email || "").trim().split("@");
    if (parts.length !== 2) return email;
    var local = parts[0];
    var domain = parts[1];
    var maskedLocal;
    if (local.length > 4) {
        maskedLocal = local.slice(0, 2) + "**" + local.slice(-2);
    } else if (local.length > 2) {
        maskedLocal = local.slice(0, 1) + "**" + local.slice(-1);
    } else {
        maskedLocal = local.slice(0, 1) + "**";
    }
    return maskedLocal + "@" + domain;
}

async function doSendOtp() {
    var email = (document.getElementById("loginEmailInput").value || "").trim();
    if (!email || !email.includes("@")) {
        toast(loginPopupMode === "company" ? "Enter a valid company email." : "Enter a valid email.", "warning");
        return;
    }
    var btn = document.getElementById("loginEmailBtn");
    var resendLink = document.getElementById("loginResendOtpLink");
    btn.disabled = true;
    btn.textContent = "Sending...";
    if (resendLink) {
        resendLink.disabled = true;
        resendLink.textContent = "Sending...";
    }
    try {
        var res = await fetch(API_BASE + "/auth/send-otp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            toast(data.detail || "Failed to send OTP.", "error");
            btn.disabled = false;
            btn.textContent = "Send verification code";
            if (resendLink) {
                resendLink.disabled = false;
                resendLink.textContent = "Resend";
            }
            return;
        }
        var emailWrap = document.getElementById("loginEmailEntryWrap");
        if (emailWrap) emailWrap.style.display = "none";
        var backBtn = document.getElementById("loginBackToPersonalBtn");
        if (backBtn) backBtn.style.display = "none";
        var sentMsg = document.getElementById("loginOtpSentMsg");
        if (sentMsg) {
            sentMsg.textContent = "";
            sentMsg.appendChild(document.createTextNode("6-digit code sent to "));
            var emailSpan = document.createElement("strong");
            emailSpan.className = "login-otp-email";
            emailSpan.textContent = maskEmailAddress(email);
            sentMsg.appendChild(emailSpan);
        }
        document.getElementById("loginOtpSection").style.display = "block";
        btn.disabled = false;
        btn.textContent = "Send verification code";
        if (resendLink) {
            resendLink.disabled = false;
            resendLink.textContent = "Resend";
        }
        document.getElementById("loginOtpInput").value = "";
        document.getElementById("loginOtpInput").focus();
        document.getElementById("loginVerifyOtpBtn").onclick = doVerifyOtp;
        document.getElementById("loginOtpInput").onkeydown = function (e) {
            if (e.key === "Enter") { e.preventDefault(); doVerifyOtp(); }
        };
    } catch (e) {
        console.error(e);
        toast("Failed to send OTP. Check your connection.", "error");
        btn.disabled = false;
        btn.textContent = "Send verification code";
        if (resendLink) {
            resendLink.disabled = false;
            resendLink.textContent = "Resend";
        }
    }
}

async function doVerifyOtp() {
    var email = (document.getElementById("loginEmailInput").value || "").trim();
    var otp = (document.getElementById("loginOtpInput").value || "").trim();
    if (!email || !email.includes("@")) {
        toast("Enter a valid email first.", "warning");
        return;
    }
    if (!otp || otp.length < 4) {
        toast("Enter the 6-digit code from your email.", "warning");
        return;
    }
    try {
        var res = await fetch(API_BASE + "/auth/verify-otp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email, otp: otp, mode: loginPopupMode || "personal" })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            toast(data.detail || "Invalid or expired code.", "error");
            return;
        }
        // Save whatever user typed in chat before login
        var pendingMsg = "";
        try { 
            var msgInput = document.getElementById("messageInput");
            if (msgInput) pendingMsg = msgInput.value || "";
        } catch(e) {}
        closeLoginPopup();
        if (loginPopupMode === "personal") {
            loginMode = "personal";
            userEmail = email;
            try { localStorage.setItem("userEmail", email); localStorage.setItem("loginMode", "personal"); } catch(e) {}
            applyPersonalLoginUI(email);
        } else {
            loginMode = "company";
            userEmail = email;
            try { localStorage.setItem("userEmail", email); localStorage.setItem("loginMode", "company"); } catch(e) {}
            applyCompanyLoginUI(email);
        }
        refreshProfileFromServer();
        showChatListLoader();
        var claimed = await claimGuestChatIfAny(email);
        if (!claimed) loadUserData(email);
        // Restore pending message after login
        try {
            if (pendingMsg) {
                var msgInput = document.getElementById("messageInput");
                if (msgInput) msgInput.value = pendingMsg;
            }
        } catch(e) {}
    } catch (e) {
        console.error(e);
        toast("Verification failed. Check your connection.", "error");
    }
    
}

/* ================= WORKSPACE LOCAL CACHE (SWR) ================= */

var WORKSPACE_LS_PREFIX = "documind_workspace_v1_";

function _workspaceCacheKey(email, mode) {
    if (!email) return "";
    return WORKSPACE_LS_PREFIX + String(mode || "personal").toLowerCase() + "_" + String(email).trim().toLowerCase();
}

function _readCachedWorkspace(email, mode) {
    var key = _workspaceCacheKey(email, mode);
    if (!key) return null;
    try {
        var raw = localStorage.getItem(key);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.chats)) return null;
        return parsed;
    } catch (e) {
        return null;
    }
}

function _saveWorkspaceToLocalStorage(email, mode, data) {
    var key = _workspaceCacheKey(email, mode);
    if (!key || !data) return;
    try {
        localStorage.setItem(key, JSON.stringify({
            email: email,
            mode: mode || "personal",
            user_id: data.user_id || null,
            is_admin: !!data.is_admin,
            display_name: data.display_name || null,
            profile_photo: data.profile_photo || null,
            chats: data.chats || [],
            global_documents: data.global_documents || [],
            chat_documents: data.chat_documents || {},
            company_documents: data.company_documents || [],
            company_show_doc_count_to_employees: !!data.company_show_doc_count_to_employees,
            company_doc_count: data.company_doc_count || { count: 0, visible: false },
            api_keys: data.api_keys || [],
            ts: Date.now()
        }));
    } catch (e) { /* quota/private mode */ }
}

function _persistCurrentWorkspaceCache() {
    if (!userEmail) return;
    var chatItems = chats.map(function (name) {
        return { id: chatIdByName[name] != null ? chatIdByName[name] : null, name: name };
    });
    var chatDocsPayload = {};
    Object.keys(chatDocuments || {}).forEach(function (k) {
        chatDocsPayload[k] = (chatDocuments[k] || []).map(function (d) {
            return { id: d.id, name: d.name, has_preview: d.has_preview !== false };
        });
    });
    _saveWorkspaceToLocalStorage(userEmail, loginMode, {
        user_id: userUserId,
        is_admin: userIsAdmin,
        display_name: _profileCache && _profileCache.display_name ? _profileCache.display_name : null,
        profile_photo: _profileCache && _profileCache.profile_photo ? _profileCache.profile_photo : null,
        chats: chatItems,
        global_documents: (globalDocuments || []).map(function (d) {
            return { id: d.id, name: d.name, has_preview: d.has_preview !== false };
        }),
        chat_documents: chatDocsPayload,
        company_documents: (companyDocuments || []).map(function (d) {
            return { id: d.id, name: d.name, has_preview: d.has_preview !== false };
        }),
        company_show_doc_count_to_employees: !!(document.getElementById("companyShowCountCheck") && document.getElementById("companyShowCountCheck").checked),
        company_doc_count: { count: 0, visible: false },
        api_keys: cachedApiKeys || []
    });
}

function _clearCachedWorkspace(email) {
    if (!email) return;
    try {
        localStorage.removeItem(_workspaceCacheKey(email, "personal"));
        localStorage.removeItem(_workspaceCacheKey(email, "company"));
    } catch (e) {}
}

function _chatsArraysEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

function _applyWorkspaceData(data, email, opts) {
    opts = opts || {};
    var prevChats = chats.slice();
    var hadVisibleChats = !!(document.querySelector("#chatList .chat-list-item"));

    userUserId = data.user_id || null;
    userIsAdmin = !!data.is_admin;
    var dispEl = document.getElementById("profileUserId");
    if (dispEl) dispEl.textContent = userUserId || "--";
    var adminSec = document.getElementById("adminSection");
    if (adminSec) adminSec.style.display = userIsAdmin ? "block" : "none";

    if (data.display_name || data.profile_photo) {
        applyProfileToUI({
            email: data.email || email,
            display_name: data.display_name,
            profile_photo: data.profile_photo
        }, { persist: !opts.fromCache });
    }

    chatIdByName = {};
    chats = (data.chats || []).map(function (c) {
        if (typeof c === "string") return c;
        if (c && c.name != null) {
            if (c.id != null) chatIdByName[c.name] = c.id;
            return c.name;
        }
        return String(c);
    });

    // Render smoothly: animate only when replacing skeleton/empty state on network load;
    // avoid re-rendering or flickering if cached list already matches!
    if (!hadVisibleChats || !_chatsArraysEqual(prevChats, chats)) {
        renderChats({ animate: !opts.fromCache && !hadVisibleChats });
    } else {
        updateActiveChatSelection();
    }

    if (loginMode === "personal") {
        globalDocuments = (data.global_documents || []).map(function (d) {
            return { id: d.id, name: d.name, file: null, has_preview: d.has_preview };
        });
        renderGlobalDocs();

        var cdMap = data.chat_documents || {};
        chats.forEach(function (chatName) {
            var list = cdMap[chatName] || [];
            chatDocuments[chatName] = list.map(function (d) {
                return { id: d.id, name: d.name, file: null, has_preview: d.has_preview };
            });
        });
        if (currentChat) renderChatDocs();

        cachedApiKeys = data.api_keys || [];
        renderGlobalApiKeysList();
        renderChatApiKeysList();
    } else if (loginMode === "company") {
        if (email && email.trim().toLowerCase().startsWith("hr@")) {
            companyDocuments = (data.company_documents || []).map(function (d) {
                return { id: d.id, name: d.name, has_preview: d.has_preview };
            });
            renderCompanyDocs();
            var check = document.getElementById("companyShowCountCheck");
            if (check) check.checked = !!data.company_show_doc_count_to_employees;
        } else {
            var countInfo = data.company_doc_count || {};
            var countEl = document.getElementById("companyDocCountEmployee");
            if (countEl) {
                if (countInfo.visible) {
                    countEl.textContent = "Company documents: " + (countInfo.count || 0);
                    countEl.style.display = "block";
                } else {
                    countEl.style.display = "none";
                }
            }
        }
        cachedApiKeys = [];
        renderGlobalApiKeysList();
        renderChatApiKeysList();
    }
    updateApiKeysSectionVisibility();
}

// Restore session from localStorage on page load
(function restoreSession() {
    function doRestore() {
        try {
            // Reset guest count if no active guest chat
            if (!localStorage.getItem("documind_guest_chat_id")) {
                localStorage.removeItem("documind_guest_msg_count");
            }

            if (localStorage.getItem("loggedOut") === "1") {
                localStorage.removeItem("loggedOut");
                return;
            }

            var savedEmail = localStorage.getItem("userEmail");
            var savedMode = localStorage.getItem("loginMode") || "personal";
            if (!savedEmail) return;

            userEmail = savedEmail;
            loginMode = savedMode;

            if (savedMode === "company") {
                applyCompanyLoginUI(savedEmail);
            } else {
                applyPersonalLoginUI(savedEmail);
            }

            var savedChat = localStorage.getItem("currentChat");
            var cachedWs = _readCachedWorkspace(savedEmail, savedMode);

            if (cachedWs) {
                // Hydrate sidebar chats, docs, and profile immediately (0ms, no sudden pop-in)
                _applyWorkspaceData(cachedWs, savedEmail, { fromCache: true });
                if (savedChat && chats.indexOf(savedChat) !== -1) {
                    selectChat(savedChat);
                }
                // Silently refresh workspace + profile in background without wiping visible sidebar
                loadUserData(savedEmail, { silent: true }).then(function () {
                    if (savedChat && !currentChat && chats.indexOf(savedChat) !== -1) {
                        selectChat(savedChat);
                    }
                });
            } else {
                // First load without cache: show clean shimmer skeleton immediately before fetching
                showChatListLoader();
                loadUserData(savedEmail).then(function () {
                    if (savedChat && chats.indexOf(savedChat) !== -1) {
                        selectChat(savedChat);
                    }
                });
            }

        } catch (e) {}
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", doRestore);
    } else {
        doRestore();
    }
})();

function googleLoginFromPopup() {
    closeLoginPopup();
    // Save pending message before redirect
    try {
        var msgInput = document.getElementById("messageInput");
        if (msgInput && msgInput.value) {
            localStorage.setItem("pendingMsg", msgInput.value);
        }
    } catch(e) {}
    googleLogin();
}

/* ================= LOAD USER DATA ================= */

async function _loadUserDataLegacyFallback(email) {
    try {
        var infoRes = await fetch(API_BASE + "/user-info?email=" + encodeURIComponent(email));
        var info = await infoRes.json();
        userUserId = info.user_id || null;
        userIsAdmin = !!info.is_admin;
        var dispEl = document.getElementById("profileUserId");
        if (dispEl) dispEl.textContent = userUserId || "--";
        var adminSec = document.getElementById("adminSection");
        if (adminSec) adminSec.style.display = userIsAdmin ? "block" : "none";
    } catch (e) {}

    const chatRes = await fetch(API_BASE + "/chats/" + encodeURIComponent(email));
    const chatData = await chatRes.json();
    chatIdByName = {};
    chats = (chatData.chats || []).map(function (c) {
        if (typeof c === "string") return c;
        if (c && c.name != null) {
            if (c.id != null) chatIdByName[c.name] = c.id;
            return c.name;
        }
        return String(c);
    });
    renderChats({ animate: true });
    if (loginMode === "personal") {
        const docRes = await fetch(API_BASE + "/documents/" + encodeURIComponent(email));
        const docData = await docRes.json();
        globalDocuments = (docData.documents || []).map(function (d) { return { id: d.id, name: d.name, file: null, has_preview: d.has_preview }; });
        renderGlobalDocs();
        await refreshApiKeys();
    }
    updateApiKeysSectionVisibility();
}

async function loadUserData(email, opts) {
    opts = opts || {};
    var shouldShowSkeleton = !opts.silent && chats.length === 0 && !document.querySelector("#chatList .chat-list-skeleton-item");
    if (shouldShowSkeleton) {
        showChatListLoader();
    }
    try {
        var wsUrl = API_BASE + "/api/workspace?email=" + encodeURIComponent(email) + "&mode=" + encodeURIComponent(loginMode || "personal");
        var res = await fetch(wsUrl);
        if (!res.ok) {
            await _loadUserDataLegacyFallback(email);
            return;
        }
        var data = await res.json();
        _applyWorkspaceData(data, email, { fromCache: false });
        _saveWorkspaceToLocalStorage(email, loginMode, data);
    } catch (error) {
        console.error("Error loading user data:", error);
        if (chats.length === 0) {
            renderChats({ animate: false });
        }
    }
}


/* ================= PERSONAL / COMPANY LOGIN UI ================= */

function applyPersonalLoginUI(email) {
    document.getElementById("loginBtn").style.display = "none";
    document.getElementById("profileBox").style.display = "block";
    var nameEl = document.getElementById("profileName");
    nameEl.title = email;
    if (!applyCachedProfileImmediately(email)) {
        nameEl.textContent = _defaultDisplayNameFromEmail(email);
    }
    document.getElementById("documentSection").style.display = "block";
    document.getElementById("documentSectionTitle").textContent = "Global Documents";
    document.getElementById("documentUploadWrap").style.display = "block";
    document.getElementById("globalDocsBlock").style.display = "block";
    var companyDocsBlock = document.getElementById("companyDocsBlock");
    if (companyDocsBlock) companyDocsBlock.style.display = "none";
    var companyShowCountWrap = document.getElementById("companyShowCountWrap");
    if (companyShowCountWrap) companyShowCountWrap.style.display = "none";
    document.getElementById("companyDocCountEmployee").style.display = "none";
    document.getElementById("companyDocHintHr").style.display = "none";
    document.getElementById("companyDocHintEmployee").style.display = "none";
    var panel = document.getElementById("chatDocsPanel");
    if (panel) panel.style.display = "block";
    renderChatDocs();
    updateApiKeysSectionVisibility();
}

function applyCompanyLoginUI(email) {
    document.getElementById("loginBtn").style.display = "none";
    document.getElementById("profileBox").style.display = "block";
    var nameEl = document.getElementById("profileName");
    nameEl.title = email;
    if (!applyCachedProfileImmediately(email)) {
        nameEl.textContent = _defaultDisplayNameFromEmail(email);
    }
    document.getElementById("documentSection").style.display = "block";
    document.getElementById("documentSectionTitle").textContent = "Company Documents";
    document.getElementById("globalDocsBlock").style.display = "none";
    var isHr = email && String(email).trim().toLowerCase().startsWith("hr@");
    document.getElementById("documentUploadWrap").style.display = isHr ? "block" : "none";
    document.getElementById("companyDocHintHr").style.display = isHr ? "block" : "none";
    var companyShowCountWrap = document.getElementById("companyShowCountWrap");
    if (companyShowCountWrap) companyShowCountWrap.style.display = isHr ? "block" : "none";
    var companyDocsBlock = document.getElementById("companyDocsBlock");
    if (companyDocsBlock) companyDocsBlock.style.display = isHr ? "block" : "none";
    document.getElementById("companyDocCountEmployee").style.display = "none";
    document.getElementById("companyDocHintEmployee").style.display = isHr ? "none" : "block";
    var panel = document.getElementById("chatDocsPanel");
    if (panel) panel.style.display = "none";
    updateApiKeysSectionVisibility();
}

function logout() {
    closeProfileDropdown();
    closeProfileModal();
    _clearCachedProfile(userEmail);
    _clearCachedWorkspace(userEmail);
    _profileCache = { email: null, display_name: null, profile_photo: null };
    var sidebarImg = document.getElementById("profilePhoto");
    if (sidebarImg) sidebarImg.src = DEFAULT_AVATAR_URL;
    var profileNameEl = document.getElementById("profileName");
    if (profileNameEl) { profileNameEl.textContent = "Account"; profileNameEl.title = ""; }
    loginMode = "guest";
    userEmail = null;
    chatIdByName = {};
    cachedApiKeys = [];
    clearGuestSession();
try { localStorage.removeItem("currentChat"); } catch(e) {}

try { 
    localStorage.removeItem("userEmail"); 
    localStorage.removeItem("loginMode"); 
    localStorage.setItem("loggedOut", "1");
    sessionStorage.clear();
} catch(e) {}
history.replaceState({}, document.title, window.location.pathname || "/");
    document.getElementById("loginBtn").style.display = "";
    document.getElementById("profileBox").style.display = "none";

    chats = [];
    globalDocuments = [];
    chatDocuments = {};
    companyDocuments = [];
    currentChat = null;

    var gar = document.getElementById("globalApiKeyReveal");
    if (gar) { gar.style.display = "none"; gar.textContent = ""; }
    var car = document.getElementById("chatApiKeyReveal");
    if (car) { car.style.display = "none"; car.textContent = ""; }
    closeChatApiKeyPopover();
    closeChatDocsUploadPopover();

    document.getElementById("chatList").innerHTML = "";
    document.getElementById("chatArea").innerHTML = "";
    document.getElementById("chatTitle").innerText = "DocuMind";
    var panel = document.getElementById("chatDocsPanel");
    if (panel) panel.style.display = "block";
    /* Keep sidebar same as after login: show Global Documents section */
    document.getElementById("documentSection").style.display = "block";
    document.getElementById("documentSectionTitle").textContent = "Global Documents";
    document.getElementById("documentUploadWrap").style.display = "block";
    document.getElementById("globalDocsBlock").style.display = "block";
    var companyDocsBlock = document.getElementById("companyDocsBlock");
    if (companyDocsBlock) companyDocsBlock.style.display = "none";
    var companyShowCountWrap = document.getElementById("companyShowCountWrap");
    if (companyShowCountWrap) companyShowCountWrap.style.display = "none";
    document.getElementById("companyDocCountEmployee").style.display = "none";
    document.getElementById("companyDocHintHr").style.display = "none";
    document.getElementById("companyDocHintEmployee").style.display = "none";
    showStartView();
    userUserId = null;
    userIsAdmin = false;
    var dispEl = document.getElementById("profileUserId");
    if (dispEl) dispEl.textContent = "--";
    var adminSec = document.getElementById("adminSection");
    if (adminSec) adminSec.style.display = "none";
    closeDatabaseView();
    renderGlobalDocs();
}

/* ---------------- GUEST CHAT (2 messages without login) ---------------- */

var GUEST_CHAT_STORAGE_KEY = "documind_guest_chat_id";
var GUEST_COUNT_STORAGE_KEY = "documind_guest_msg_count";

function getOrCreateGuestChatId() {
    try {
        var id = localStorage.getItem(GUEST_CHAT_STORAGE_KEY);
        if (id) return id;
        var uuid = "guest-" + crypto.randomUUID();
        localStorage.setItem(GUEST_CHAT_STORAGE_KEY, uuid);
        return uuid;
    } catch (e) {
        return "guest-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    }
}

function getGuestMessageCount() {
    try {
        var n = parseInt(localStorage.getItem(GUEST_COUNT_STORAGE_KEY), 10);
        return isNaN(n) ? 0 : n;
    } catch (e) {
        return 0;
    }
}

function setGuestMessageCount(n) {
    try {
        localStorage.setItem(GUEST_COUNT_STORAGE_KEY, String(n));
    } catch (e) {}
}

function clearGuestSession() {
    try {
        localStorage.removeItem(GUEST_CHAT_STORAGE_KEY);
        localStorage.removeItem(GUEST_COUNT_STORAGE_KEY);
    } catch (e) {}
}

/** If user had a guest chat, claim it so all messages get the user's display_id and chat is renamed to "Chat 1". No message reload to avoid refresh. Call after successful login. Returns true if a chat was claimed. */
async function claimGuestChatIfAny(email) {
    try {
        var guestChatId = localStorage.getItem(GUEST_CHAT_STORAGE_KEY);
        if (!guestChatId) return false;
        var res = await fetch(API_BASE + "/chats/claim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ guest_chat_name: guestChatId, email: email })
        });
        if (!res.ok) return false;
        var data = await res.json().catch(function () { return {}; });
        clearGuestSession();
        var newName = (data.name && data.name.trim()) ? data.name.trim() : guestChatId;

        currentChat = newName;
        try { localStorage.setItem("currentChat", newName); } catch(e) {}
        document.getElementById("chatTitle").innerText = newName;
        // Keep existing messages in the DOM — no reload (server already has them after claim).
        var gi = chats.indexOf(guestChatId);
        if (gi !== -1) chats[gi] = newName;
        else if (chats.indexOf(newName) === -1) chats.unshift(newName);
        if (chatIdByName[guestChatId] !== undefined) {
            chatIdByName[newName] = chatIdByName[guestChatId];
            delete chatIdByName[guestChatId];
        }
        renderChats({ animate: false });

        loadUserData(email, { silent: true }).catch(function (err) {
            console.error("Error loading user data after guest claim", err);
        });
        return true;
    } catch (e) {
        console.error("Claim guest chat error", e);
        clearGuestSession();
        return false;
    }
}

/** Tracks created chats that haven't been used yet (no message, no doc, no API key).
    Used so clicking "+ New Chat" reuses an existing empty chat instead of piling up empties. */
var _emptyChats = (function () {
    var s = {};
    return {
        add: function (name) { if (name) s[name] = true; },
        remove: function (name) { if (name) delete s[name]; },
        has: function (name) { return !!s[name]; },
        first: function () { for (var k in s) { if (s.hasOwnProperty(k)) return k; } return null; },
        clearAll: function () { s = {}; }
    };
})();

/** Slim animated bar at the top — for lightweight transitions like opening a new empty chat. */
function showTopProgress() {
    var bar = document.getElementById("topProgressBar");
    if (bar) bar.classList.add("is-active");
}
function hideTopProgress() {
    var bar = document.getElementById("topProgressBar");
    if (bar) bar.classList.remove("is-active");
}

/** Polished skeleton loader for chat history. Shows immediately on chat click. */
function showChatLoading(label) {
    var chatArea = document.getElementById("chatArea");
    if (!chatArea) return;
    var html =
        '<div class="chat-loading" id="chatLoading" role="status" aria-live="polite" aria-label="Loading messages">' +
        '<div class="chat-loading-row">' +
            '<div class="chat-loading-avatar"></div>' +
            '<div class="chat-loading-bubble chat-loading-bubble--med"></div>' +
        '</div>' +
        '<div class="chat-loading-row chat-loading-row--user">' +
            '<div class="chat-loading-bubble chat-loading-bubble--short"></div>' +
        '</div>' +
        '<div class="chat-loading-row">' +
            '<div class="chat-loading-avatar"></div>' +
            '<div class="chat-loading-bubble chat-loading-bubble--long"></div>' +
        '</div>' +
        '<div class="chat-loading-row chat-loading-row--user">' +
            '<div class="chat-loading-bubble chat-loading-bubble--med"></div>' +
        '</div>' +
        '<div class="chat-loading-status">' +
            '<span class="chat-loading-spinner" aria-hidden="true"></span>' +
            '<span>' + (label || "Loading chat…") + '</span>' +
        '</div>' +
        '</div>';
    chatArea.innerHTML = html;
}

function hideChatLoading() {
    var el = document.getElementById("chatLoading");
    if (el && el.parentNode) el.parentNode.removeChild(el);
}

/** Render an array of messages using a single fragment + one scroll for fast loads. */
function renderMessagesBatch(messages) {
    var chatArea = document.getElementById("chatArea");
    if (!chatArea) return;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < messages.length; i++) {
        var msg = messages[i];
        var node = buildMessageNode(msg.content, msg.role);
        if (node) frag.appendChild(node);
    }
    chatArea.appendChild(frag);
    requestAnimationFrame(function () {
        scrollChatToBottomSmooth();
    });
}

/** Token to ignore stale responses when the user rapidly switches chats. */
var _chatLoadToken = 0;

/** Load messages for currentChat from server and re-render. Used after claiming guest chat so messages show under user. */
async function loadMessagesForCurrentChat() {
    if (!currentChat || !userEmail) return;
    var chatArea = document.getElementById("chatArea");
    if (!chatArea) return;
    var token = ++_chatLoadToken;
    showTopProgress();
    try {
        var res = await fetch(
            API_BASE + "/messages/" + encodeURIComponent(userEmail) + "/" + encodeURIComponent(currentChat)
        );
        var data = await res.json();
        if (token !== _chatLoadToken) {
            hideTopProgress();
            return;
        }
        var messages = data.messages || [];
        chatArea.innerHTML = "";
        renderMessagesBatch(messages);
        if (messages.length > 0) {
            showChatView();
        } else {
            showStartView();
        }
    } catch (e) {
        console.error("Error loading messages for current chat", e);
        showStartView();
    } finally {
        hideTopProgress();
    }
}

/* ---------------- CHAT LOGIC ---------------- */

/** Creates a new chat on server and in local state. Returns the new chat name or null on failure. Does not select it. */
async function createNewChatAndReturnName() {
    if (!userEmail) return null;
    if (!userUserId) {
        try {
            var r = await fetch(API_BASE + "/user-info?email=" + encodeURIComponent(userEmail));
            var info = await r.json();
            userUserId = info.user_id || null;
            var dispEl = document.getElementById("profileUserId");
            if (dispEl) dispEl.textContent = userUserId || "--";
        } catch (e) {}
    }
    var n = 1;
    while (chats.indexOf("New Chat " + n) !== -1) n++;
    var chatName = "New Chat " + n;
    try {
        var createRes = await fetch(API_BASE + "/chats", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, name: chatName, mode: loginMode || "personal" })
        });
        var createData = await createRes.json().catch(function () { return {}; });
        if (!createRes.ok && createRes.status !== 200) return null;
        if (createData.chat_id != null) chatIdByName[chatName] = createData.chat_id;
    } catch (err) {
        console.error("Create chat error", err);
        return null;
    }
    chats.push(chatName);
    chatDocuments[chatName] = [];
    _persistCurrentWorkspaceCache();
    return chatName;
}

async function createChat() {
    if (!userEmail) {
        toast("Please sign in first.", "info");
        return;
    }

    // Do not create or count a chat in DB/sidebar until the user sends their 1st prompt.
    closeSidebar();
    closeDatabaseView();
    closeChatDocsUploadPopover();
    currentChat = null;
    try { localStorage.removeItem("currentChat"); } catch (e) {}

    var chatArea = document.getElementById("chatArea");
    if (chatArea) chatArea.innerHTML = "";
    var titleEl = document.getElementById("chatTitle");
    if (titleEl) titleEl.innerText = "New Chat";
    var cc = document.getElementById("chatContainer");
    if (cc) cc.classList.remove("has-messages");

    updateActiveChatSelection();
    renderChatDocs();
    updateApiKeysSectionVisibility();

    var msgInput = document.getElementById("messageInput");
    if (msgInput) msgInput.focus();
}

function updateActiveChatSelection() {
    var chatList = document.getElementById("chatList");
    if (!chatList) return false;
    var items = chatList.querySelectorAll(".chat-list-item");
    if (items.length !== chats.length) return false;
    var found = !currentChat;
    for (var i = 0; i < items.length; i++) {
        var name = items[i].getAttribute("data-chat-name");
        if (name === currentChat) {
            items[i].classList.add("chat-list-item-active");
            found = true;
        } else {
            items[i].classList.remove("chat-list-item-active");
        }
        items[i].classList.remove("is-loading");
    }
    return found;
}

function renderChats(opts) {
    var options = opts || {};
    var animate = !!options.animate;
    const chatList = document.getElementById("chatList");
    if (!chatList) return;
    chatList.innerHTML = "";

    if (!chats.length) {
        if (userEmail) {
            var emptyLi = document.createElement("li");
            emptyLi.className = "chat-list-empty";
            emptyLi.textContent = "No chats yet — start one above";
            chatList.appendChild(emptyLi);
        }
        return;
    }

    chats.forEach(function (chat, idx) {
        const li = document.createElement("li");
        li.className = "chat-list-item" + (chat === currentChat ? " chat-list-item-active" : "") + (animate ? " chat-list-item--enter" : "");
        if (animate) {
            li.style.animationDelay = Math.min(idx * 24, 160) + "ms";
        }
        li.setAttribute("data-chat-name", chat);

        const iconSpan = document.createElement("span");
        iconSpan.className = "chat-item-icon";
        iconSpan.setAttribute("aria-hidden", "true");
        iconSpan.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

        const nameWrap = document.createElement("span");
        nameWrap.className = "chat-name-wrap";
        const nameSpan = document.createElement("span");
        nameSpan.className = "chat-name-text";
        nameSpan.textContent = (chat && String(chat).indexOf("guest-") === 0) ? "Guest chat" : chat;
        nameWrap.appendChild(nameSpan);

        const actions = document.createElement("div");
        actions.className = "chat-item-actions";
        const menuBtn = document.createElement("button");
        menuBtn.type = "button";
        menuBtn.className = "chat-menu-btn";
        menuBtn.setAttribute("aria-label", "Chat options");
        menuBtn.innerHTML = "&#8942;";
        const dropdown = document.createElement("div");
        dropdown.className = "chat-menu-dropdown";
        dropdown.setAttribute("role", "menu");
        const renameBtn = document.createElement("button");
        renameBtn.type = "button";
        renameBtn.className = "chat-menu-rename";
        renameBtn.textContent = "Rename";
        renameBtn.setAttribute("role", "menuitem");
        dropdown.appendChild(renameBtn);

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "chat-menu-delete";
        deleteBtn.textContent = "Delete";
        deleteBtn.setAttribute("role", "menuitem");
        dropdown.appendChild(deleteBtn);

        actions.appendChild(menuBtn);
        actions.appendChild(dropdown);

        li.appendChild(iconSpan);
        li.appendChild(nameWrap);
        li.appendChild(actions);

        li.onclick = function (e) {
            if (e.target && e.target.closest && e.target.closest(".chat-item-actions")) return;
            if (li.querySelector(".chat-name-edit")) return;
            selectChat(chat);
        };
        menuBtn.onclick = function (e) {
            e.stopPropagation();
            var wasOpen = dropdown.classList.contains("open");
            closeAllChatMenus();
            if (!wasOpen) {
                dropdown.classList.add("open");
                li.classList.add("chat-list-item--menu-open");
            }
        };
        renameBtn.onclick = function (e) {
            e.stopPropagation();
            closeAllChatMenus();
            startRenameChat(li, chat, nameSpan);
        };
        deleteBtn.onclick = function (e) {
            e.stopPropagation();
            closeAllChatMenus();
            deleteChatFromAccount(chat);
        };

        chatList.appendChild(li);
    });
}

function closeAllChatMenus() {
    document.querySelectorAll(".chat-menu-dropdown.open").forEach(function (el) { el.classList.remove("open"); });
    document.querySelectorAll(".chat-list-item--menu-open").forEach(function (el) { el.classList.remove("chat-list-item--menu-open"); });
}

function startRenameChat(li, oldName, nameSpan) {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "chat-name-edit";
    input.value = oldName;
    const wrap = li.querySelector(".chat-name-wrap");
    wrap.replaceChild(input, nameSpan);
    input.focus();
    input.select();

    function finishRename() {
        const newName = input.value.trim();
        wrap.removeChild(input);
        const span = document.createElement("span");
        span.className = "chat-name-text";
        span.textContent = newName ? newName : oldName;
        wrap.appendChild(span);
        span.onclick = function (e) { e.stopPropagation(); selectChat(newName || oldName); };

        if (newName && newName !== oldName) {
            renameChatOnServer(oldName, newName);
        }
        input.removeEventListener("blur", finishRename);
        input.removeEventListener("keydown", onKey);
    }

    function onKey(e) {
        if (e.key === "Enter") { e.preventDefault(); finishRename(); }
        if (e.key === "Escape") {
            e.preventDefault();
            input.value = oldName;
            finishRename();
        }
    }

    input.addEventListener("blur", finishRename);
    input.addEventListener("keydown", onKey);
}

function applyLocalChatRename(oldName, newName) {
    const idx = chats.indexOf(oldName);
    if (idx !== -1) chats[idx] = newName;
    if (currentChat === oldName) {
        currentChat = newName;
        try { localStorage.setItem("currentChat", newName); } catch (e) {}
        var titleEl = document.getElementById("chatTitle");
        if (titleEl) titleEl.innerText = newName;
    }
    if (chatDocuments[oldName] !== undefined) {
        chatDocuments[newName] = chatDocuments[oldName];
        delete chatDocuments[oldName];
    }
    if (chatIdByName[oldName] !== undefined) {
        chatIdByName[newName] = chatIdByName[oldName];
        delete chatIdByName[oldName];
    }
    renderChats({ animate: false });
    _persistCurrentWorkspaceCache();
}

function isGenericChatName(name) {
    var n = String(name || "").trim();
    if (!n) return false;
    return /^(new chat\s*\d*|chat\s*\d+|default|guest-.*)$/i.test(n);
}

async function autoTitleChatIfNeeded(chatName, promptText) {
    if (!userEmail || !chatName || !promptText) return;
    if (!isGenericChatName(chatName)) return;
    try {
        var res = await fetch(API_BASE + "/chats/auto-title", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email: userEmail,
                old_name: chatName,
                prompt: promptText
            })
        });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data.ok && data.new_name && data.new_name !== chatName) {
            applyLocalChatRename(chatName, data.new_name);
        }
    } catch (err) {
        console.warn("autoTitleChatIfNeeded:", err);
    }
}

async function deleteChatFromAccount(chatName) {
    if (!chatName) return;
    var displayLabel = (String(chatName).indexOf("guest-") === 0) ? "Guest chat" : chatName;
    var ok = await confirmDialog('Delete "' + displayLabel + '"? It will be removed from your chat list.', {
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        danger: true
    });
    if (!ok) return;

    if (userEmail && String(chatName).indexOf("guest-") !== 0) {
        try {
            var res = await fetch(API_BASE + "/chats/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: userEmail, name: chatName })
            });
            if (!res.ok && res.status !== 404) {
                var data = await res.json().catch(function () { return {}; });
                toast(data.detail || "Could not delete chat.", "error");
                return;
            }
        } catch (err) {
            console.error("Delete chat error:", err);
            toast("Could not delete chat. Check your connection.", "error");
            return;
        }
    }

    chats = chats.filter(function (c) { return c !== chatName; });
    delete chatDocuments[chatName];
    delete chatIdByName[chatName];
    _emptyChats.remove(chatName);
    renderChats({ animate: false });
    _persistCurrentWorkspaceCache();

    if (currentChat === chatName) {
        if (chats.length > 0) {
            selectChat(chats[0]);
        } else {
            currentChat = null;
            try { localStorage.removeItem("currentChat"); } catch (e) {}
            var chatArea = document.getElementById("chatArea");
            if (chatArea) chatArea.innerHTML = "";
            var titleEl = document.getElementById("chatTitle");
            if (titleEl) titleEl.innerText = "DocuMind";
            var cc = document.getElementById("chatContainer");
            if (cc) cc.classList.remove("has-messages");
            updateApiKeysSectionVisibility();
        }
    }
    toast("Chat deleted.", "success");
}

async function renameChatOnServer(oldName, newName) {
    if (!userEmail) return;
    try {
        const res = await fetch(API_BASE + "/chats/rename", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, old_name: oldName, new_name: newName })
        });
        const data = await res.json();
        if (res.ok && data.ok) {
            applyLocalChatRename(oldName, newName);
            closeChatApiKeyPopover();
            closeChatDocsUploadPopover();
        } else {
            const msg = Array.isArray(data.detail) ? data.detail.map(function (x) { return x.msg || x; }).join(" ") : (data.detail || "Rename failed");
            toast(msg, "error");
        }
    } catch (err) {
        console.error("Rename error", err);
        toast("Rename failed. Is the backend running?", "error");
    }
}

async function selectChat(chatName, opts) {
    var options = opts || {};
    closeSidebar();
    closeDatabaseView();
    closeChatApiKeyPopover();
    closeChatDocsUploadPopover();
    currentChat = chatName;
    try { localStorage.setItem("currentChat", chatName); } catch(e) {}
    document.getElementById("chatTitle").innerText = chatName;
    var chatArea = document.getElementById("chatArea");

    if (!updateActiveChatSelection()) {
        renderChats({ animate: false });
    }

    var token = ++_chatLoadToken;
    var isKnownEmpty = !!options.knownEmpty || _emptyChats.has(chatName);
    if (isKnownEmpty) {
        if (chatArea) chatArea.innerHTML = "";
        showStartView();
    } else {
        showChatView();
        showChatLoading("Loading conversation…");
    }
    showTopProgress();

    var panel = document.getElementById("chatDocsPanel");
    if (panel) panel.style.display = (loginMode === "company") ? "none" : "block";

    var docsPromise = Promise.resolve();
    if (loginMode === "personal" && panel) {
        if (!chatDocuments[chatName]) {
            docsPromise = fetch(API_BASE + "/documents/" + encodeURIComponent(userEmail) + "/" + encodeURIComponent(chatName))
                .then(function (r) { return r.json(); })
                .then(function (chatDocData) {
                    var chatDocList = (chatDocData && chatDocData.documents) || [];
                    chatDocuments[chatName] = chatDocList.map(function (d) {
                        return { id: d.id, name: d.name, file: null, has_preview: d.has_preview };
                    });
                })
                .catch(function (err) {
                    console.error("Error loading docs for chat", err);
                    chatDocuments[chatName] = [];
                });
        }
    }

    var messagesPromise = fetch(
        API_BASE + "/messages/" + encodeURIComponent(userEmail) + "/" + encodeURIComponent(chatName)
    )
    .then(function (res) { return res.json(); })
    .catch(function (err) {
        console.error("Error loading messages:", err);
        return { messages: [] };
    });

    var results;
    try {
        results = await Promise.all([messagesPromise, docsPromise]);
    } catch (e) {
        results = [{ messages: [] }];
    }

    if (token !== _chatLoadToken) {
        hideTopProgress();
        return;
    }

    var data = results[0] || { messages: [] };
    var messages = data.messages || [];

    if (chatArea) chatArea.innerHTML = "";
    if (messages.length > 0) {
        renderMessagesBatch(messages);
        showChatView();
        _emptyChats.remove(chatName);
    } else {
        showStartView();
    }
    hideTopProgress();

    if (loginMode === "personal" && panel) renderChatDocs();
    updateApiKeysSectionVisibility();
    renderChatApiKeysList();
}

/* ---------------- USER API KEYS (personal) ---------------- */

function updateApiKeysSectionVisibility() {
    var s = document.getElementById("sidebarApiKeysSection");
    var personal = loginMode === "personal" && !!userEmail;
    if (s) s.style.display = personal ? "block" : "none";
    if (!personal || !currentChat) {
        closeChatDocsUploadPopover();
    }
    updateSidebarApiKeysBadge();
    updateChatApiActiveDot();
}

function updateSidebarApiKeysBadge() {
    var badge = document.getElementById("sidebarApiKeysCountBadge");
    if (!badge) return;
    var count = (cachedApiKeys || []).filter(function (k) { return !k.revoked_at; }).length;
    if (count > 0 && loginMode === "personal" && userEmail) {
        badge.textContent = String(count);
        badge.style.display = "inline-flex";
    } else {
        badge.style.display = "none";
    }
}

function updateChatApiActiveDot() {
    var dot = document.getElementById("chatApiActiveDot");
    if (!dot) return;
    if (loginMode !== "personal" || !userEmail || !currentChat) {
        dot.style.display = "none";
        return;
    }
    var cid = chatIdByName[currentChat];
    if (cid == null) {
        dot.style.display = "none";
        return;
    }
    var hasKey = (cachedApiKeys || []).some(function (k) {
        return !k.revoked_at && k.scope === "chat" && Number(k.chat_id) === Number(cid);
    });
    dot.style.display = hasKey ? "inline-flex" : "none";
}

function closeChatApiKeyPopover() {
    // Removed per-chat API key popover; kept as no-op for existing callers.
}

function toggleChatApiKeyPopover(e) {
    if (e) e.stopPropagation();
    openApiKeysModal();
}

function closeChatDocsUploadPopover() {
    var pop = document.getElementById("chatDocsUploadPopover");
    var btn = document.getElementById("chatDocsUploadPopoverBtn");
    if (pop) {
        pop.classList.remove("chat-docs-upload-popover--open");
        pop.setAttribute("aria-hidden", "true");
    }
    if (btn) btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", closeChatDocsUploadPopoverOnOutside);
}

function closeChatDocsUploadPopoverOnOutside(e) {
    var wrap = document.querySelector(".chat-docs-upload-toolbar-inner");
    if (wrap && !wrap.contains(e.target)) {
        closeChatDocsUploadPopover();
    }
}

function toggleChatDocsUploadPopover(e) {
    if (e) e.stopPropagation();
    var pop = document.getElementById("chatDocsUploadPopover");
    var btn = document.getElementById("chatDocsUploadPopoverBtn");
    if (!pop || !btn) return;
    if (pop.classList.contains("chat-docs-upload-popover--open")) {
        closeChatDocsUploadPopover();
        return;
    }
    closeChatApiKeyPopover();
    pop.classList.add("chat-docs-upload-popover--open");
    pop.setAttribute("aria-hidden", "false");
    btn.setAttribute("aria-expanded", "true");
    setTimeout(function () {
        document.addEventListener("click", closeChatDocsUploadPopoverOnOutside);
    }, 0);
}

async function refreshApiKeys() {
    if (!userEmail || loginMode !== "personal") return;
    try {
        var res = await fetch(API_BASE + "/api-keys/list?email=" + encodeURIComponent(userEmail));
        var data = await res.json().catch(function () { return {}; });
        cachedApiKeys = data.keys || [];
        if (data.warning) console.warn(data.warning);
        renderGlobalApiKeysList();
        renderChatApiKeysList();
        _persistCurrentWorkspaceCache();
    } catch (e) {
        console.error("refreshApiKeys", e);
    }
}

function getChatNameById(cid) {
    if (cid == null) return "";
    var target = Number(cid);
    var names = Object.keys(chatIdByName || {});
    for (var i = 0; i < names.length; i++) {
        if (Number(chatIdByName[names[i]]) === target) return names[i];
    }
    return "Chat #" + cid;
}

function populateApiKeyScopeOptions() {
    var sel = document.getElementById("apiKeyScopeSelect");
    if (!sel) return;
    var prev = sel.value;
    sel.innerHTML = "";

    var optGlobal = document.createElement("option");
    optGlobal.value = "__global__";
    optGlobal.textContent = "Global Documents (all global PDFs)";
    sel.appendChild(optGlobal);

    var seen = {};
    var chatNames = [];
    Object.keys(chatIdByName || {}).forEach(function (name) {
        if (name && !seen[name]) {
            seen[name] = 1;
            chatNames.push(name);
        }
    });
    var listItems = document.querySelectorAll("#chatList li[data-chat]");
    listItems.forEach(function (li) {
        var nm = li.getAttribute("data-chat");
        if (nm && !seen[nm]) {
            seen[nm] = 1;
            chatNames.push(nm);
        }
    });

    chatNames.forEach(function (name) {
        var opt = document.createElement("option");
        opt.value = name;
        opt.textContent = "Chat: " + name;
        sel.appendChild(opt);
    });

    if (prev && Array.prototype.some.call(sel.options, function (o) { return o.value === prev; })) {
        sel.value = prev;
    } else if (currentChat && seen[currentChat]) {
        sel.value = currentChat;
    } else {
        sel.value = "__global__";
    }
}

function openApiKeysModal() {
    if (!userEmail || loginMode !== "personal") {
        toast("Please sign in with a Personal account to manage API keys.", "info");
        return;
    }
    window.location.href = "/api-keys";
}

function closeApiKeysModal() {
    var modal = document.getElementById("apiKeysModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
}

function renderUnifiedApiKeys() {
    updateSidebarApiKeysBadge();
    updateChatApiActiveDot();
    var ul = document.getElementById("unifiedApiKeysList");
    if (!ul) return;
    ul.innerHTML = "";
    var keys = cachedApiKeys || [];
    if (!keys.length) {
        var empty = document.createElement("li");
        empty.className = "apikeys-empty";
        empty.textContent = "No API keys created yet. Select Global Documents or a chat above to create one.";
        ul.appendChild(empty);
        return;
    }
    keys.forEach(function (k) {
        var li = document.createElement("li");
        li.className = "apikeys-item";

        var info = document.createElement("div");
        info.className = "apikeys-item-info";

        var scopeBadge = document.createElement("span");
        var isGlobal = k.scope === "global";
        scopeBadge.className = "apikeys-scope-badge " + (isGlobal ? "apikeys-scope-badge--global" : "apikeys-scope-badge--chat");
        scopeBadge.textContent = isGlobal ? "Global Documents" : ("Chat: " + getChatNameById(k.chat_id));

        var meta = document.createElement("span");
        meta.className = "apikeys-item-meta";
        meta.textContent = (k.label ? k.label + " · " : "") + (k.key_hint || "dm_••••");

        info.appendChild(scopeBadge);
        info.appendChild(meta);

        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "api-keys-revoke apikeys-revoke-btn";
        btn.textContent = "Revoke";
        btn.onclick = function () { revokeApiKey(k.id); };

        li.appendChild(info);
        li.appendChild(btn);
        ul.appendChild(li);
    });
}

function renderGlobalApiKeysList() {
    renderUnifiedApiKeys();
}

function renderChatApiKeysList() {
    updateChatApiActiveDot();
    var modal = document.getElementById("apiKeysModal");
    if (modal && modal.classList.contains("is-open")) {
        populateApiKeyScopeOptions();
        renderUnifiedApiKeys();
    }
}

async function createUnifiedApiKey() {
    if (!userEmail || loginMode !== "personal") return;
    var sel = document.getElementById("apiKeyScopeSelect");
    var labelIn = document.getElementById("apiKeyLabelInput");
    var revealBox = document.getElementById("unifiedApiKeyReveal");
    var revealCode = document.getElementById("unifiedApiKeyRevealCode");
    var createBtn = document.getElementById("unifiedApiKeyCreateBtn");

    var scopeVal = sel ? sel.value : "__global__";
    var isGlobal = scopeVal === "__global__";
    var label = labelIn ? labelIn.value.trim() : "";

    var payload = isGlobal
        ? { email: userEmail, scope: "global", label: label || null }
        : { email: userEmail, scope: "chat", chat_name: scopeVal, label: label || null };

    if (createBtn) {
        createBtn.disabled = true;
        createBtn.textContent = "Creating...";
    }
    try {
        var res = await fetch(API_BASE + "/api-keys/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            toast((data.detail && (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail))) || "Could not create key", "error");
            return;
        }
        if (revealBox && revealCode) {
            revealCode.textContent = data.api_key || "";
            revealBox.style.display = "block";
        }
        if (labelIn) labelIn.value = "";
        if (!isGlobal && scopeVal) _emptyChats.remove(scopeVal);
        await refreshApiKeys();
        toast(isGlobal ? "Global API key created." : ("API key created for " + scopeVal + "."), "success");
    } catch (e) {
        console.error(e);
        toast("Could not create API key.", "error");
    } finally {
        if (createBtn) {
            createBtn.disabled = false;
            createBtn.textContent = "Create API key";
        }
    }
}

function copyRevealedApiKey() {
    var code = document.getElementById("unifiedApiKeyRevealCode");
    if (!code || !code.textContent) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code.textContent).then(function () {
            toast("API key copied to clipboard.", "success");
        }).catch(function () {
            toast("Copy failed — select and copy manually.", "warning");
        });
    }
}

async function revokeApiKey(keyId) {
    if (!userEmail) return;
    if (!(await confirmDialog("Revoke this API key? Apps using it will stop working.", { confirmLabel: "Revoke", cancelLabel: "Cancel", danger: true }))) return;
    try {
        var res = await fetch(API_BASE + "/api-keys/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, key_id: keyId })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            toast(data.detail || "Could not revoke.", "error");
            return;
        }
        await refreshApiKeys();
        toast("Key revoked.", "success");
    } catch (e) {
        console.error(e);
        toast("Could not revoke key.", "error");
    }
}

/* ---------------- DOCUMENTS (PERSONAL MODE ONLY) ---------------- */

function checkLoginBeforeUpload(event) {
    if (!userEmail) {
        event.preventDefault();
        toast("Please signin first.", "info");
    }
}

function uploadGlobal() {
    if (loginMode !== "personal") return;
    const file = document.getElementById("globalUpload").files[0];
    if (!file) return;
    globalDocuments.push({ name: file.name, file: file });
    renderGlobalDocs();
    document.getElementById("globalUpload").value = "";
}

async function uploadChatDoc() {
    if (!userEmail) {
        toast("Please sign in to upload documents.", "info");
        return;
    }
    if (loginMode !== "personal") return;
    if (!currentChat) {
        if (userEmail) {
            var created = await createNewChatAndReturnName();
            if (!created) {
                toast("Could not create chat first.", "error");
                return;
            }
            currentChat = created;
            renderChats({ animate: false });
        } else {
            toast("Select a chat first.", "info");
            return;
        }
    }
    const fileInput = document.getElementById("chatUpload");
    const file = fileInput.files[0];
    if (!file) return;
    var ok = file.type === "application/pdf" || (file.type && file.type.indexOf("image/") === 0);
    if (!ok) {
        toast("Only PDF and images (JPG, PNG, GIF, etc.) are supported.", "warning");
        return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("email", userEmail || "guest");
    formData.append("chat", currentChat);
    formData.append("mode", loginMode === "company" ? "company" : "personal");

    var uploadNotice = null;
    try {
        uploadNotice = toast("Uploading…", "loading", { persistent: true });
        const response = await fetch(API_BASE + "/upload", {
            method: "POST",
            body: formData
        });
        const data = await response.json();
        if (uploadNotice) removeToast(uploadNotice);
        uploadNotice = null;
        if (data.error) {
            toast(data.error, "error");
            return;
        }
        chatDocuments[currentChat] = chatDocuments[currentChat] || [];
        chatDocuments[currentChat].push({ id: data.document_id, name: file.name, file: file, has_preview: true });
        _emptyChats.remove(currentChat);
        renderChatDocs();
        _persistCurrentWorkspaceCache();
        fileInput.value = "";
        if (data.message) toast(data.message, "success");
    } catch (err) {
        if (uploadNotice) removeToast(uploadNotice);
        console.error("Chat document upload error:", err);
        toast("Upload failed. Is the backend running?", "error");
    }
}

function openDocPreview(doc) {
    if (!doc) return;
    if ((doc.id && doc.has_preview !== false) && userEmail) {
        var url = API_BASE + "/documents/file/" + doc.id + "?email=" + encodeURIComponent(userEmail);
        window.open(url, "_blank", "noopener");
        return;
    }
    if (doc.file) {
        var blobUrl = URL.createObjectURL(doc.file);
        window.open(blobUrl, "_blank", "noopener");
        setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 60000);
        return;
    }
    toast("Preview is not available for this document.", "info");
}

function toggleGlobalDocsList() {
    var list = document.getElementById("globalDocs");
    list.classList.toggle("doc-list-collapsed");
}

function toggleChatDocsList() {
    var list = document.getElementById("chatDocs");
    if (!list) return;
    list.classList.toggle("doc-list-collapsed");
}

function renderGlobalDocs() {
    var list = document.getElementById("globalDocs");
    var toggleBtn = document.getElementById("globalDocsToggle");
    if (!list || !toggleBtn) return;
    var n = globalDocuments.length;
    toggleBtn.textContent = "Documents uploaded " + n;
    list.innerHTML = "";
    list.classList.add("doc-list-collapsed");
    globalDocuments.forEach(function (doc) {
        var li = document.createElement("li");
        li.className = "doc-item";
        var link = document.createElement("a");
        link.className = "doc-link";
        link.textContent = doc.name;
        link.title = (doc.has_preview || doc.file || (doc.id && doc.has_preview !== false)) ? "Open preview" : "Preview not available";
        link.href = "#";
        link.onclick = function (e) {
            e.preventDefault();
            openDocPreview(doc);
        };
        var removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "doc-remove-btn";
        removeBtn.innerHTML = "&times;";
        removeBtn.title = "Remove document";
        removeBtn.onclick = function (e) {
            e.stopPropagation();
            removeGlobalDoc(doc.id);
        };
        li.appendChild(link);
        li.appendChild(removeBtn);
        list.appendChild(li);
    });
}

async function removeGlobalDoc(docId) {
    if (!(await confirmDialog("Remove this document from your library?", { confirmLabel: "Remove", cancelLabel: "Cancel", danger: true }))) return;
    if (!userEmail) return;
    try {
        var res = await fetch(API_BASE + "/documents/" + docId + "?email=" + encodeURIComponent(userEmail), { method: "DELETE" });
        if (!res.ok) {
            var data = await res.json().catch(function () { return {}; });
            toast(data.detail || "Could not delete document.", "error");
            return;
        }
    } catch (e) {
        console.error(e);
        toast("Could not delete document.", "error");
        return;
    }
    globalDocuments = globalDocuments.filter(function (d) { return d.id !== docId; });
    renderGlobalDocs();
    _persistCurrentWorkspaceCache();
    toast("Document removed.", "success");
}

function toggleCompanyDocsList() {
    var list = document.getElementById("companyDocsList");
    if (list) list.classList.toggle("doc-list-collapsed");
}

function renderCompanyDocs() {
    var list = document.getElementById("companyDocsList");
    var toggleBtn = document.getElementById("companyDocsToggle");
    if (!list || !toggleBtn) return;
    var n = companyDocuments.length;
    toggleBtn.textContent = "Documents uploaded " + n;
    list.innerHTML = "";
    list.classList.add("doc-list-collapsed");
    companyDocuments.forEach(function (doc) {
        var li = document.createElement("li");
        li.className = "doc-item";
        var link = document.createElement("a");
        link.className = "doc-link";
        link.textContent = doc.name;
        link.title = (doc.has_preview !== false) ? "Open preview" : "Preview not available";
        link.href = "#";
        link.onclick = function (e) {
            e.preventDefault();
            openDocPreview(doc);
        };
        var removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "doc-remove-btn";
        removeBtn.innerHTML = "&times;";
        removeBtn.title = "Remove document";
        removeBtn.onclick = function (e) {
            e.stopPropagation();
            removeCompanyDoc(doc.id);
        };
        li.appendChild(link);
        li.appendChild(removeBtn);
        list.appendChild(li);
    });
}

async function removeCompanyDoc(docId) {
    if (!(await confirmDialog("Remove this company document?", { confirmLabel: "Remove", cancelLabel: "Cancel", danger: true }))) return;
    if (!userEmail) return;
    try {
        var res = await fetch(API_BASE + "/documents/" + docId + "?email=" + encodeURIComponent(userEmail), { method: "DELETE" });
        if (!res.ok) {
            var data = await res.json().catch(function () { return {}; });
            toast(data.detail || "Could not delete document.", "error");
            return;
        }
    } catch (e) {
        console.error(e);
        toast("Could not delete document.", "error");
        return;
    }
    companyDocuments = companyDocuments.filter(function (d) { return d.id !== docId; });
    renderCompanyDocs();
    toast("Document removed.", "success");
}

async function toggleCompanyShowCountToEmployees() {
    var check = document.getElementById("companyShowCountCheck");
    if (!check || !userEmail) return;
    try {
        var res = await fetch(API_BASE + "/company/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, show_doc_count_to_employees: check.checked })
        });
        if (!res.ok) {
            var data = await res.json().catch(function () { return {}; });
            toast(data.detail || "Could not update setting.", "error");
            check.checked = !check.checked;
        }
    } catch (e) {
        console.error(e);
        check.checked = !check.checked;
        toast("Could not update setting.", "error");
    }
}

/** Reserved for resize hooks; chat docs list lives in the upload popover (no DOM reparenting). */
function layoutChatDocsPanelForViewport() {}

function renderChatDocs() {
    if (loginMode !== "personal") return;
    var list = document.getElementById("chatDocs");
    var toggleBtn = document.getElementById("chatDocsToggle");
    if (!toggleBtn || !list) return;
    var docs = currentChat ? chatDocuments[currentChat] || [] : [];
    var n = docs.length;
    toggleBtn.textContent = "Documents uploaded " + n;
    toggleBtn.setAttribute("data-count", n);
    list.innerHTML = "";
    list.classList.add("doc-list-collapsed");
    if (!currentChat) return;
    docs.forEach(function (doc) {
        var li = document.createElement("li");
        li.className = "doc-item chat-doc-item";
        var link = document.createElement("a");
        link.className = "doc-link";
        link.textContent = doc.name;
        link.title = (doc.has_preview || doc.file || (doc.id && doc.has_preview !== false)) ? "Open preview" : "Preview not available";
        link.href = "#";
        link.onclick = function (e) {
            e.preventDefault();
            openDocPreview(doc);
        };
        var removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "doc-remove-btn";
        removeBtn.innerHTML = "&times;";
        removeBtn.title = "Remove document";
        removeBtn.onclick = function (e) {
            e.stopPropagation();
            removeChatDoc(doc.id);
        };
        li.appendChild(link);
        li.appendChild(removeBtn);
        list.appendChild(li);
    });
}

async function removeChatDoc(docId) {
    if (!(await confirmDialog("Remove this document from the current chat?", { confirmLabel: "Remove", cancelLabel: "Cancel", danger: true }))) return;
    if (!currentChat || !userEmail) return;
    try {
        var res = await fetch(API_BASE + "/documents/" + docId + "?email=" + encodeURIComponent(userEmail), { method: "DELETE" });
        if (!res.ok) {
            var data = await res.json().catch(function () { return {}; });
            toast(data.detail || "Could not delete document.", "error");
            return;
        }
    } catch (e) {
        console.error(e);
        toast("Could not delete document.", "error");
        return;
    }
    chatDocuments[currentChat] = (chatDocuments[currentChat] || []).filter(function (d) { return d.id !== docId; });
    renderChatDocs();
    _persistCurrentWorkspaceCache();
    toast("Document removed from chat.", "success");
}

/* ---------------- SEND MESSAGE ---------------- */

function showStartView() {
    var container = document.getElementById("chatContainer");
    if (container) container.classList.remove("has-messages");
}

function showChatView() {
    var container = document.getElementById("chatContainer");
    if (container) container.classList.add("has-messages");
}

function useQuickPrompt(btn) {
    var input = document.getElementById("messageInput");
    if (!input || !btn) return;
    input.value = (btn.textContent || "").trim();
    input.focus();
}

(function setupEnterToSend() {
    var input = document.getElementById("messageInput");
    if (input) {
        input.addEventListener("keydown", function (e) {
            if (e.key === "Enter") {
                e.preventDefault();
                sendMessage();
            }
        });
    }
})();

async function sendMessage() {
    var input = document.getElementById("messageInput");
    if (!input) return;
    const message = input.value;

    if (!message || !message.trim()) return;

    /** Voice submit sets awaitingReply before sendMessage; must clear on every exit path or mic stays dead. */
    var voiceModeOn = !!(window.VoiceMode && window.VoiceMode.isActive());
    function finishVoicePending() {
        if (voiceModeOn && window.VoiceMode) {
            window.VoiceMode.handleAssistantReply("");
        }
    }

    if (!currentChat) {
        if (!userEmail) {
            currentChat = getOrCreateGuestChatId();
            document.getElementById("chatTitle").innerText = "Guest chat";
        } else {
            var newName = await createNewChatAndReturnName();
            if (!newName) {
                toast("Could not create chat. Is the backend running?", "error");
                finishVoicePending();
                return;
            }
            currentChat = newName;
            document.getElementById("chatTitle").innerText = currentChat;
            var panel = document.getElementById("chatDocsPanel");
            if (loginMode === "personal" && panel) {
                panel.style.display = "block";
                renderChatDocs();
            }
            renderChats();
        }
    }

    if (!userEmail && getGuestMessageCount() >= 2) {
        openLoginPopup();
        toast("Please sign in to continue chatting.", "info");
        finishVoicePending();
        return;
    }

    var isVoiceTurn = voiceModeOn;
    var voiceFetchAbort = null;
    var voiceFetchTimeout = null;
    if (isVoiceTurn) {
        voiceFetchAbort = new AbortController();
        voiceFetchTimeout = setTimeout(function () {
            try {
                voiceFetchAbort.abort();
            } catch (e) {}
        }, 120000);
    }

    if (userEmail && !currentChat) {
        var draftName = "New Chat";
        if (chats.indexOf(draftName) !== -1) {
            var n = 2;
            while (chats.indexOf("New Chat " + n) !== -1) n++;
            draftName = "New Chat " + n;
        }
        currentChat = draftName;
        chats.push(draftName);
        chatDocuments[draftName] = chatDocuments[draftName] || [];
        try { localStorage.setItem("currentChat", draftName); } catch (e) {}
        var titleEl = document.getElementById("chatTitle");
        if (titleEl) titleEl.innerText = draftName;
        renderChats({ animate: false });
        _persistCurrentWorkspaceCache();
    }

    var isFirstUserMsg = document.querySelectorAll("#chatArea .message.user").length === 0;
    var chatAtSend = currentChat;
    if (currentChat) _emptyChats.remove(currentChat);
    addMessage(message, "user", { voice: isVoiceTurn });
    input.value = "";
    if (!document.getElementById("chatContainer").classList.contains("has-messages")) {
        showChatView();
        requestAnimationFrame(function () {
            scrollChatToBottomSmooth();
        });
    }
    addTypingIndicator(message);

    fetch(API_BASE + "/chat/stream", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream"
        },
        signal: voiceFetchAbort ? voiceFetchAbort.signal : undefined,
        body: JSON.stringify({
            mode: userEmail ? loginMode : "personal",
            email: userEmail || "guest",
            chat: currentChat,
            message: message,
            voice: isVoiceTurn,
            voice_ui_lang:
                isVoiceTurn && window.VoiceMode && typeof window.VoiceMode.getLang === "function"
                    ? window.VoiceMode.getLang()
                    : undefined
        })
    })
    .then(function (res) {
        return consumeChatStreamResponse(res, { voice: isVoiceTurn });
    })
    .then(function (result) {
        if (userEmail && isFirstUserMsg && isGenericChatName(chatAtSend)) {
            autoTitleChatIfNeeded(chatAtSend, message);
        }
        if (result && result.ok && !userEmail) {
            setGuestMessageCount(getGuestMessageCount() + 1);
        }
        // Always end the voice turn (clears awaitingReply) even if the model body is empty — otherwise
        // the mic never restarts and the user gets no follow-up after e.g. language switch + Hindi ask.
        if (window.VoiceMode && window.VoiceMode.isActive()) {
            window.VoiceMode.handleAssistantReply(
                result && result.assistantText != null ? String(result.assistantText) : ""
            );
        }
    })
    .catch(function (error) {
        console.error("Error:", error);
        removeTypingIndicator();
        addMessage("Error: " + (error.message || "Server unreachable. Is the backend running?"), "bot");
        if (window.VoiceMode && window.VoiceMode.isActive()) {
            window.VoiceMode.handleError(error.message || "Sorry, something went wrong.");
        }
    })
    .finally(function () {
        if (voiceFetchTimeout) clearTimeout(voiceFetchTimeout);
        if (window.VoiceMode && window.VoiceMode.recoverIfStuckAwaitingReply) {
            window.VoiceMode.recoverIfStuckAwaitingReply();
        }
    });
}

var _typingTimer = null;
var _lastThinkingKey = "";

function getUploadedDocCountForStatus() {
    try {
        var emp = document.getElementById("companyDocCountEmployee");
        if (emp && emp.style.display !== "none") {
            var mEmp = (emp.textContent || "").match(/\d+/);
            if (mEmp) return parseInt(mEmp[0], 10) || 0;
        }
        var toggleBtn = document.querySelector(".doc-toggle-btn, #docsToggleBtn");
        if (toggleBtn) {
            var m = (toggleBtn.textContent || "").match(/(\d+)/);
            if (m) return parseInt(m[1], 10) || 0;
        }
        var list = document.getElementById("docsList");
        if (list) return list.querySelectorAll(".doc-item, li").length;
    } catch (e) {}
    return 0;
}

function extractPromptTopic(promptText) {
    var clean = String(promptText || "")
        .toLowerCase()
        .replace(/[^\w\s'-]/g, " ")
        .trim();
    if (!clean) return "";
    var stop = {
        a: 1, an: 1, the: 1, is: 1, are: 1, was: 1, were: 1, be: 1, been: 1,
        am: 1, do: 1, does: 1, did: 1, can: 1, could: 1, would: 1, should: 1,
        will: 1, what: 1, which: 1, who: 1, whom: 1, whose: 1, when: 1, where: 1,
        why: 1, how: 1, tell: 1, me: 1, my: 1, our: 1, your: 1, please: 1,
        plz: 1, check: 1, again: 1, give: 1, show: 1, find: 1, search: 1,
        explain: 1, about: 1, in: 1, on: 1, at: 1, for: 1, to: 1, of: 1,
        from: 1, with: 1, by: 1, and: 1, or: 1, it: 1, this: 1, that: 1,
        these: 1, those: 1, i: 1, we: 1, you: 1, they: 1, he: 1, she: 1,
        hi: 1, hello: 1, hey: 1, hyy: 1, doc: 1, docs: 1, document: 1,
        documents: 1, pdf: 1, pdfs: 1, file: 1, files: 1, summarize: 1,
        summary: 1, compare: 1, difference: 1, versus: 1, between: 1
    };
    var seen = {};
    var words = clean.split(/\s+/).filter(function (w) {
        if (w.length <= 2 || stop[w] || seen[w]) return false;
        seen[w] = 1;
        return true;
    });
    if (!words.length) return "";
    var topic = words.slice(0, 3).join(" ");
    if (topic.length > 26) topic = topic.slice(0, 24).trim() + "…";
    return topic;
}

function pickNonRepeating(options) {
    if (!options || !options.length) return "";
    if (options.length === 1) return options[0];
    var idx = Math.floor(Math.random() * options.length);
    if (options[idx] === _lastThinkingKey) {
        idx = (idx + 1) % options.length;
    }
    _lastThinkingKey = options[idx];
    return options[idx];
}

function buildThinkingSteps(promptText) {
    var raw = String(promptText || "").trim();
    var lower = raw.toLowerCase();
    var docCount = getUploadedDocCountForStatus();
    var hasDocs = docCount > 0;
    var topic = extractPromptTopic(raw);
    var topicQuoted = topic ? ' "' + topic + '"' : "";

    if (/^(hi|hii|hyy|hello|hey|yo|sup|good\s+(morning|afternoon|evening)|thanks|thank you|ok|okay)[!.\s]*$/i.test(raw)) {
        return [
            pickNonRepeating(["Thinking…", "Reading your message…"]),
            "Preparing reply…"
        ];
    }

    if (/\b(again|recheck|re-check|double check|verify|confirm|retry)\b/i.test(lower)) {
        return [
            pickNonRepeating([
                "Re-checking your request…",
                "Reviewing previous context…"
            ]),
            hasDocs
                ? (topic ? "Re-scanning documents for" + topicQuoted + "…" : "Cross-checking uploaded documents…")
                : "Double-checking details" + topicQuoted + "…",
            pickNonRepeating([
                "Verifying findings…",
                "Confirming accuracy…"
            ]),
            "Preparing updated response…"
        ];
    }

    if (/\b(summariz\w*|summary|overview|tl;dr|tldr|key points|highlights|brief)\b/i.test(lower)) {
        return [
            hasDocs ? "Scanning document sections…" : "Analyzing your request…",
            topic ? "Extracting key points on" + topicQuoted + "…" : "Identifying main takeaways…",
            pickNonRepeating([
                "Synthesizing summary…",
                "Organizing highlights…"
            ]),
            "Polishing overview…"
        ];
    }

    if (/\b(compare|difference|differ|vs\.?|versus|between|contrast)\b/i.test(lower)) {
        return [
            hasDocs ? "Locating relevant sections…" : "Analyzing comparison criteria…",
            topic ? "Comparing details for" + topicQuoted + "…" : "Evaluating key differences…",
            "Structuring comparison…",
            "Finalizing answer…"
        ];
    }

    if (/\b(code|error|bug|exception|api|function|script|sql|python|javascript|json|fix)\b/i.test(lower)) {
        return [
            pickNonRepeating([
                "Analyzing technical query…",
                "Inspecting problem details…"
            ]),
            topic ? "Checking references for" + topicQuoted + "…" : (hasDocs ? "Scanning technical docs…" : "Evaluating logic…"),
            "Drafting solution…"
        ];
    }

    if (hasDocs) {
        return [
            pickNonRepeating([
                "Checking " + docCount + (docCount === 1 ? " document…" : " documents…"),
                "Scanning uploaded documents…",
                "Searching document index…"
            ]),
            topic
                ? pickNonRepeating([
                    "Searching for" + topicQuoted + "…",
                    "Matching passages on" + topicQuoted + "…",
                    "Reading sections about" + topicQuoted + "…"
                ])
                : pickNonRepeating([
                    "Retrieving relevant passages…",
                    "Cross-referencing key sections…"
                ]),
            pickNonRepeating([
                "Synthesizing answer…",
                "Drafting grounded response…"
            ])
        ];
    }

    return [
        pickNonRepeating([
            "Understanding your question…",
            "Analyzing prompt…"
        ]),
        topic
            ? pickNonRepeating([
                "Exploring" + topicQuoted + "…",
                "Gathering context on" + topicQuoted + "…"
            ])
            : "Checking context…",
        pickNonRepeating([
            "Formulating response…",
            "Drafting answer…"
        ])
    ];
}

function addTypingIndicator(promptText) {
    removeTypingIndicator();
    var chatArea = document.getElementById("chatArea");
    if (!chatArea) return;
    var steps = buildThinkingSteps(promptText);
    var stepIdx = 0;

    var wrapper = document.createElement("div");
    wrapper.className = "typing-indicator-wrapper message-row message-row--assistant";
    wrapper.setAttribute("data-typing", "1");
    wrapper.style.display = "flex";
    wrapper.style.alignItems = "flex-start";
    wrapper.style.marginBottom = "10px";

    var avatar = document.createElement("img");
    avatar.className = "message-avatar message-avatar--bot";
    avatar.src = BOT_AVATAR_URL;
    avatar.alt = "DocuMind";

    var messageDiv = document.createElement("div");
    messageDiv.className = "message bot typing-indicator";
    messageDiv.setAttribute("aria-label", "DocuMind is thinking");

    var dotsSpan = document.createElement("span");
    dotsSpan.className = "typing-dots";
    dotsSpan.setAttribute("aria-hidden", "true");
    dotsSpan.innerHTML = "<span></span><span></span><span></span>";

    var statusSpan = document.createElement("span");
    statusSpan.className = "typing-status-text";
    statusSpan.textContent = steps[0] || "Thinking…";

    messageDiv.appendChild(dotsSpan);
    messageDiv.appendChild(statusSpan);
    wrapper.appendChild(avatar);
    wrapper.appendChild(messageDiv);
    chatArea.appendChild(wrapper);
    scrollChatToBottomSmooth();

    if (steps.length > 1) {
        _typingTimer = setInterval(function () {
            if (!document.body.contains(statusSpan)) {
                clearInterval(_typingTimer);
                _typingTimer = null;
                return;
            }
            stepIdx = (stepIdx + 1) % steps.length;
            statusSpan.classList.add("is-swapping");
            setTimeout(function () {
                if (!document.body.contains(statusSpan)) return;
                statusSpan.textContent = steps[stepIdx];
                statusSpan.classList.remove("is-swapping");
            }, 140);
        }, 1550);
    }
}

function removeTypingIndicator() {
    if (_typingTimer) {
        clearInterval(_typingTimer);
        _typingTimer = null;
    }
    var el = document.querySelector(".typing-indicator-wrapper");
    if (el) el.remove();
}

/** XSS-safe lightweight markdown formatter for assistant responses. */
function formatChatMarkdown(raw) {
    var text = String(raw == null ? "" : raw).replace(/\r\n/g, "\n");
    var codeBlocks = [];
    text = text.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, function (_, lang, code) {
        var idx = codeBlocks.length;
        codeBlocks.push('<pre class="msg-code-block"><code>' + escapeHtml(code.replace(/\n$/, "")) + "</code></pre>");
        return "\x00CB" + idx + "\x00";
    });

    var inlineCodes = [];
    text = text.replace(/`([^`\n]+)`/g, function (_, code) {
        var idx = inlineCodes.length;
        inlineCodes.push('<code class="msg-inline-code">' + escapeHtml(code) + "</code>");
        return "\x00IC" + idx + "\x00";
    });

    var escaped = escapeHtml(text);
    escaped = escaped.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    escaped = escaped.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

    var lines = escaped.split("\n");
    var out = [];
    var inList = false;
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        if (bullet) {
            if (!inList) { out.push('<ul class="msg-list">'); inList = true; }
            out.push("<li>" + bullet[1] + "</li>");
        } else {
            if (inList) { out.push("</ul>"); inList = false; }
            if (line.match(/^\s*#{1,3}\s+(.*)$/)) {
                out.push('<div class="msg-heading">' + line.replace(/^\s*#{1,3}\s+/, "") + "</div>");
            } else if (line.trim() === "") {
                out.push('<div class="msg-spacer"></div>');
            } else {
                out.push(line + "<br>");
            }
        }
    }
    if (inList) out.push("</ul>");

    var html = out.join("").replace(/(<br>)+$/, "");
    html = html.replace(/\x00IC(\d+)\x00/g, function (_, idx) { return inlineCodes[Number(idx)] || ""; });
    html = html.replace(/\x00CB(\d+)\x00/g, function (_, idx) { return codeBlocks[Number(idx)] || ""; });
    return html;
}

/** Empty bot bubble for SSE chunks (same layout as addMessage role bot). */
function createStreamingBotMessage(opts) {
    var voice = !!(opts && opts.voice);
    var chatArea = document.getElementById("chatArea");
    var wrapper = document.createElement("div");
    wrapper.className = "message-row message-row--assistant";
    wrapper.style.display = "flex";
    wrapper.style.alignItems = "flex-start";
    wrapper.style.marginBottom = "10px";
    var avatar = document.createElement("img");
    avatar.className = "message-avatar message-avatar--bot";
    avatar.src = BOT_AVATAR_URL;
    avatar.alt = "DocuMind";
    var messageDiv = document.createElement("div");
    messageDiv.className = "message bot";
    if (voice) messageDiv.classList.add("message--voice");
    messageDiv.innerText = voice ? "\u00ab" : "";
    wrapper.appendChild(avatar);
    wrapper.appendChild(messageDiv);
    chatArea.appendChild(wrapper);
    scrollChatToBottomSmooth();
    var fullText = "";
    var finalized = false;
    return {
        append: function (s) {
            fullText += s;
            if (voice) {
                messageDiv.innerText = "\u00ab" + fullText;
            } else {
                messageDiv.innerText += s;
            }
            scrollChatToBottomSmooth();
        },
        finalize: function () {
            if (finalized) return;
            finalized = true;
            if (voice) {
                messageDiv.innerText = "\u00ab" + fullText.trim() + "\u00bb";
            } else if (fullText.trim()) {
                messageDiv.innerHTML = formatChatMarkdown(fullText);
            }
        },
        getText: function () {
            return fullText;
        }
    };
}

/**
 * Read POST /chat/stream SSE: JSON lines data: {"t":"d","c":"..."} | {"t":"done"} | {"t":"e","m":"..."}
 * @returns {Promise<{ ok: boolean, hadAssistantBubble: boolean }>}
 */
function consumeChatStreamResponse(res, streamOpts) {
    if (!res.ok) {
        return res.text().then(function (t) {
            throw new Error(res.status + " " + (t || res.statusText));
        });
    }
    if (!res.body || typeof res.body.getReader !== "function") {
        return Promise.reject(new Error("Streaming not supported in this browser."));
    }
    var voice = !!(streamOpts && streamOpts.voice);
    var reader = res.body.getReader();
    var dec = new TextDecoder();
    var buf = "";
    var streamBubble = null;
    var sawDone = false;
    var sawError = false;

    function parseSseBlocks(text) {
        var parts = text.split("\n\n");
        for (var i = 0; i < parts.length; i++) {
            var block = parts[i].trim();
            if (!block) continue;
            var lines = block.split("\n");
            for (var j = 0; j < lines.length; j++) {
                var ln = lines[j].trim();
                if (ln.indexOf("data:") !== 0) continue;
                var payload = ln.slice(5).trim();
                var ev;
                try {
                    ev = JSON.parse(payload);
                } catch (e) {
                    continue;
                }
                if (ev.t === "d" && ev.c != null) {
                    removeTypingIndicator();
                    if (!streamBubble) streamBubble = createStreamingBotMessage({ voice: voice });
                    streamBubble.append(String(ev.c));
                } else if (ev.t === "done") {
                    removeTypingIndicator();
                    if (streamBubble) streamBubble.finalize();
                    sawDone = true;
                } else if (ev.t === "e") {
                    removeTypingIndicator();
                    sawError = true;
                    var em = ev.m != null ? String(ev.m) : "Unknown error";
                    if (streamBubble) {
                        streamBubble.append("\n\n" + em);
                    } else {
                        addMessage("Error: " + em, "bot");
                    }
                }
            }
        }
    }

    function pump() {
        return reader.read().then(function (x) {
            if (x.value) {
                buf += dec.decode(x.value, { stream: !x.done });
            }
            if (x.done) {
                parseSseBlocks(buf);
                buf = "";
                removeTypingIndicator();
                if (streamBubble) streamBubble.finalize();
                if (!sawDone && !sawError && !streamBubble) {
                    addMessage("No reply from server.", "bot");
                }
                return {
                    ok: sawDone && !sawError,
                    hadAssistantBubble: !!streamBubble,
                    assistantText: streamBubble ? streamBubble.getText() : ""
                };
            }
            var lastSep = buf.lastIndexOf("\n\n");
            if (lastSep !== -1) {
                parseSseBlocks(buf.slice(0, lastSep + 2));
                buf = buf.slice(lastSep + 2);
            }
            return pump();
        });
    }
    return pump();
}

/** Detects a stored voice turn (wrapped in « … » by the server). */
function isVoiceWrappedText(text) {
    var s = (text == null ? "" : String(text)).trim();
    return s.length >= 2 && s.charAt(0) === "\u00ab" && s.charAt(s.length - 1) === "\u00bb";
}

/** Build a single message DOM node (without inserting). Used by addMessage and batch loaders. */
function buildMessageNode(text, role, opts) {
    var options = opts || {};
    var voice = !!options.voice || isVoiceWrappedText(text);

    var displayText = String(text == null ? "" : text);
    if (voice && !isVoiceWrappedText(displayText)) {
        displayText = "\u00ab" + displayText.trim() + "\u00bb";
    }

    var wrapper = document.createElement("div");
    wrapper.className = "message-row";
    wrapper.style.display = "flex";
    wrapper.style.alignItems = "flex-start";
    wrapper.style.marginBottom = "10px";

    var roleClass = (role === "user") ? "user" : "bot";
    var messageDiv = document.createElement("div");
    messageDiv.className = "message " + roleClass;
    if (voice) messageDiv.classList.add("message--voice");
    if (roleClass === "bot") {
        if (voice) {
            messageDiv.innerText = displayText;
        } else {
            messageDiv.innerHTML = formatChatMarkdown(displayText);
        }
    } else {
        messageDiv.innerText = displayText;
    }

    if (role === "user") {
        wrapper.style.justifyContent = "flex-end";
        wrapper.appendChild(messageDiv);
    } else {
        wrapper.classList.add("message-row--assistant");
        var avatar = document.createElement("img");
        avatar.className = "message-avatar message-avatar--bot";
        avatar.src = BOT_AVATAR_URL;
        avatar.alt = "DocuMind";
        avatar.loading = "lazy";
        wrapper.appendChild(avatar);
        wrapper.appendChild(messageDiv);
    }
    return wrapper;
}

function addMessage(text, role, opts) {
    var chatArea = document.getElementById("chatArea");
    if (!chatArea) return;
    var node = buildMessageNode(text, role, opts);
    if (node) {
        chatArea.appendChild(node);
        scrollChatToBottomSmooth();
    }
}

async function uploadDocument() {

    const fileInput = document.getElementById("globalUpload");
    const file = fileInput.files[0];

    if (!file) {
        toast("Please select a file first.", "info");
        return;
    }

    if (!userEmail) {
        toast("Please signin first.", "info");
        return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("email", userEmail);
    formData.append("mode", loginMode === "company" ? "company" : "personal");
    // Global/company uploads: no chat. (Chat-specific docs use the Chat Documents panel in personal mode.)

    var uploadNotice = null;
    try {
        uploadNotice = toast("Uploading…", "loading", { persistent: true });
        const response = await fetch(API_BASE + "/upload", {
            method: "POST",
            body: formData
        });

        var data = {};
        try {
            var ct = response.headers.get("Content-Type") || "";
            if (ct.includes("application/json")) {
                data = await response.json();
            }
        } catch (e) {
            console.error("Upload response parse error", e);
        }

        if (uploadNotice) removeToast(uploadNotice);
        uploadNotice = null;

        if (!response.ok) {
            toast(data.detail || data.error || "Upload failed.", "error");
            fileInput.value = "";
            return;
        }
        if (data.error) {
            toast(data.error, "error");
            fileInput.value = "";
            return;
        }
        if (loginMode === "personal" && data.message) {
            globalDocuments.push({ id: data.document_id, name: file.name, file: file, has_preview: true });
            renderGlobalDocs();
            _persistCurrentWorkspaceCache();
        }
        if (loginMode === "company") {
            if (data.document_id != null) {
                companyDocuments.push({ id: data.document_id, name: file.name, has_preview: true });
                renderCompanyDocs();
                _persistCurrentWorkspaceCache();
            }
            toast("Document uploaded and processed. Colleagues on your company domain can ask about it in chat.", "success");
        } else {
            toast(data.message || "Document uploaded and processed.", "success");
        }
        fileInput.value = "";
    } catch (error) {
        if (uploadNotice) removeToast(uploadNotice);
        console.error("Upload error:", error);
        toast("Upload failed. Check the console and that the backend is running.", "error");
    }
}

/* ---------------- ADMIN DATABASE VIEW ---------------- */

function openDatabaseView() {
    if (!userEmail || !userIsAdmin) return;
    var mainPanel = document.getElementById("mainChatPanel");
    var dbView = document.getElementById("databaseView");
    if (mainPanel) mainPanel.style.display = "none";
    if (dbView) dbView.style.display = "flex";
    fetchDatabaseAndAdmins();
}

function closeDatabaseView() {
    var mainPanel = document.getElementById("mainChatPanel");
    var dbView = document.getElementById("databaseView");
    if (mainPanel) mainPanel.style.display = "flex";
    if (dbView) dbView.style.display = "none";
}

async function fetchDatabaseAndAdmins() {
    if (!userEmail) return;
    try {
        var dbRes = await fetch(API_BASE + "/admin/database?email=" + encodeURIComponent(userEmail));
        if (!dbRes.ok) {
            toast("Admin access denied or error loading data.", "error");
            return;
        }
        dbData = await dbRes.json();
        var superAdmin = isSuperAdmin();
        var addSection = document.getElementById("adminAddAdminSection");
        if (addSection) addSection.style.display = superAdmin ? "block" : "none";
        if (superAdmin) {
            var adminsRes = await fetch(API_BASE + "/admin/admins?email=" + encodeURIComponent(userEmail));
            if (adminsRes.ok) {
                var adminsData = await adminsRes.json();
                renderAdminListWithRemove(adminsData.admins || [], true);
            } else {
                renderAdminListWithRemove([], true);
            }
        } else {
            var toggleBtn = document.getElementById("adminListToggle");
            var listEl = document.getElementById("adminListCollapsible");
            if (toggleBtn) toggleBtn.style.display = "none";
            if (listEl) listEl.innerHTML = "";
        }
        renderDbTab();
        setupDbTabs();
        setupDbSearch();
    } catch (e) {
        console.error("Error loading admin data", e);
        toast("Could not load database. Is the backend running?", "error");
    }
}

function setupDbTabs() {
    document.querySelectorAll(".db-tab").forEach(function (btn) {
        btn.onclick = function () {
            document.querySelectorAll(".db-tab").forEach(function (b) { b.classList.remove("active"); });
            btn.classList.add("active");
            renderDbTab();
        };
    });
}

function renderDbTab() {
    var active = document.querySelector(".db-tab.active");
    var tableName = active ? active.getAttribute("data-table") : "users";
    var container = document.getElementById("dbTableContent");
    var searchInput = document.getElementById("dbSearchInput");
    var searchTerm = (searchInput && searchInput.value) ? searchInput.value.trim().toLowerCase() : "";
    if (!container || !dbData) return;
    var rows = dbData[tableName] || [];
    if (searchTerm) {
        rows = rows.filter(function (row) {
            return Object.keys(row).some(function (k) {
                var v = row[k];
                if (v === null || v === undefined) return false;
                return String(v).toLowerCase().indexOf(searchTerm) !== -1;
            });
        });
    }
    if (rows.length === 0) {
        container.innerHTML = "<p class=\"db-empty\">No rows" + (searchTerm ? " matching search" : "") + "</p>";
        return;
    }
    var keys = Object.keys(rows[0]);
    var html = "<table class=\"db-table\"><thead><tr>";
    keys.forEach(function (k) {
        html += "<th>" + escapeHtml(k) + "</th>";
    });
    if (tableName === "documents") html += "<th>Actions</th>";
    html += "</tr></thead><tbody>";
    rows.forEach(function (row) {
        html += "<tr>";
        keys.forEach(function (k) {
            var v = row[k];
            if (v === null || v === undefined) v = "";
            var str = typeof v === "object" ? JSON.stringify(v) : String(v);
            if (str.length > 200) str = str.substring(0, 200) + "...";
            html += "<td>" + escapeHtml(str) + "</td>";
        });
        if (tableName === "documents" && row.id != null) {
            var docUrl = API_BASE + "/documents/file/" + row.id + "?email=" + encodeURIComponent(userEmail || "");
            html += "<td><a href=\"" + escapeHtml(docUrl) + "\" target=\"_blank\" rel=\"noopener\" class=\"db-doc-link\">View / Download</a></td>";
        }
        html += "</tr>";
    });
    html += "</tbody></table>";
    container.innerHTML = html;
}

function setupDbSearch() {
    var searchInput = document.getElementById("dbSearchInput");
    if (!searchInput) return;
    searchInput.value = "";
    searchInput.oninput = function () { renderDbTab(); };
}

function escapeHtml(s) {
    if (s === null || s === undefined) return "";
    var div = document.createElement("div");
    div.textContent = s;
    return div.innerHTML;
}

async function addAdminEmail() {
    var input = document.getElementById("newAdminEmail");
    if (!input || !userEmail) return;
    var newEmail = (input.value || "").trim();
    if (!newEmail || !newEmail.includes("@")) {
        toast("Enter a valid email address.", "warning");
        return;
    }
    try {
        var res = await fetch(API_BASE + "/admin/admins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, new_admin_email: newEmail })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            toast(data.detail || "Failed to add admin.", "error");
            return;
        }
        input.value = "";
        renderAdminListWithRemove(data.admins || [], true);
        toast(data.message || "Admin added.", "success");
    } catch (e) {
        console.error("Add admin error", e);
        toast("Failed to add admin.", "error");
    }
}

function toggleAdminList() {
    var list = document.getElementById("adminListCollapsible");
    if (list) list.classList.toggle("doc-list-collapsed");
}

function renderAdminListWithRemove(admins, showRemoveButtons) {
    var toggleBtn = document.getElementById("adminListToggle");
    var listEl = document.getElementById("adminListCollapsible");
    if (!toggleBtn || !listEl) return;
    var superAdmin = showRemoveButtons === true;
    var n = (admins && admins.length) || 0;
    toggleBtn.textContent = "Admins (" + n + ")";
    toggleBtn.style.display = "block";
    if (n === 0) {
        listEl.innerHTML = "<li class=\"admin-list-li admin-list-empty\">No admins listed.</li>";
        listEl.classList.add("doc-list-collapsed");
        return;
    }
    var html = "";
    admins.forEach(function (email) {
        html += "<li class=\"admin-list-li\"><span class=\"admin-email\">" + escapeHtml(email) + "</span>";
        if (superAdmin) {
            var safeEmail = escapeHtml(email).replace(/"/g, "&quot;");
            html += " <button type=\"button\" class=\"admin-remove-btn\" data-remove-email=\"" + safeEmail + "\">Remove</button>";
        }
        html += "</li>";
    });
    listEl.innerHTML = html;
    if (superAdmin) {
        listEl.querySelectorAll(".admin-remove-btn").forEach(function (btn) {
            btn.onclick = function () { removeAdminEmail(btn.getAttribute("data-remove-email")); };
        });
    }
}

async function removeAdminEmail(emailToRemove) {
    if (!userEmail || !emailToRemove) return;
    if (!(await confirmDialog("Remove " + emailToRemove + " from admins?", { confirmLabel: "Remove", cancelLabel: "Cancel", danger: true }))) return;
    try {
        var res = await fetch(API_BASE + "/admin/admins/remove", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, remove_admin_email: emailToRemove })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            toast(data.detail || "Failed to remove admin.", "error");
            return;
        }
        renderAdminListWithRemove(data.admins || [], true);
        toast(data.message || "Admin removed.", "success");
        if ((data.admins || []).indexOf(userEmail) === -1) {
            userIsAdmin = false;
            var adminSec = document.getElementById("adminSection");
            if (adminSec) adminSec.style.display = "none";
            closeDatabaseView();
        }
    } catch (e) {
        console.error("Remove admin error", e);
        toast("Failed to remove admin.", "error");
    }
}

// Close chat dropdowns when clicking outside
document.addEventListener("click", function () {
    closeAllChatMenus();
});


function googleLogin() {
    window.location.href = API_BASE + "/login/google";
}

(function checkGoogleLoginCallback() {
    var params = new URLSearchParams(window.location.search);
    var error = params.get("error");
    var message = params.get("message");
    if (error === "oauth" && message) {
        try { message = decodeURIComponent(message); } catch (e) {}
        toast(message, "error");
        history.replaceState({}, document.title, window.location.pathname || "/");
        return;
    }
    var email = params.get("email");
    if (!email) return;
    userEmail = email;
    loginMode = "personal";
    try { localStorage.setItem("userEmail", email); localStorage.setItem("loginMode", "personal"); } catch(e) {}
    document.getElementById("loginBtn").style.display = "none";
    document.getElementById("profileBox").style.display = "block";
    document.getElementById("profileName").title = email;
    if (!applyCachedProfileImmediately(email)) {
        document.getElementById("profileName").textContent = _defaultDisplayNameFromEmail(email);
    }
    document.getElementById("documentSection").style.display = "block";
    document.getElementById("documentSectionTitle").textContent = "Global Documents";
    document.getElementById("documentUploadWrap").style.display = "block";
    document.getElementById("globalDocsBlock").style.display = "block";
    var companyDocsBlock = document.getElementById("companyDocsBlock");
    if (companyDocsBlock) companyDocsBlock.style.display = "none";
    var companyShowCountWrap = document.getElementById("companyShowCountWrap");
    if (companyShowCountWrap) companyShowCountWrap.style.display = "none";
    document.getElementById("companyDocCountEmployee").style.display = "none";
    document.getElementById("companyDocHintHr").style.display = "none";
    document.getElementById("companyDocHintEmployee").style.display = "none";
    var panel = document.getElementById("chatDocsPanel");
    if (panel) panel.style.display = "block";
    renderChatDocs();
    refreshProfileFromServer();
    showChatListLoader();
    claimGuestChatIfAny(email).then(function (claimed) {
    if (!claimed) loadUserData(email).catch(function (e) { console.error("Error loading user data after Google login", e); });
    // Restore pending message
    try {
        var pending = localStorage.getItem("pendingMsg");
        if (pending) {
            var msgInput = document.getElementById("messageInput");
            if (msgInput) msgInput.value = pending;
            localStorage.removeItem("pendingMsg");
        }
    } catch(e) {}
});
    history.replaceState({}, document.title, window.location.pathname || "/");
})();

/* Update Chat Documents toggle text, mobile count, and input placeholder on resize */
(function setupChatDocsToggleResize() {
    function updateMessageInputPlaceholder() {
        var input = document.getElementById("messageInput");
        if (!input) return;
        var mobile = input.getAttribute("data-placeholder-mobile");
        var desktop = input.getAttribute("data-placeholder-desktop");
        if (mobile && desktop) {
            input.placeholder = window.innerWidth <= 768 ? mobile : desktop;
        }
    }
    function updateChatDocsToggleText() {
        var toggleBtn = document.getElementById("chatDocsToggle");
        if (toggleBtn) {
            var n = toggleBtn.getAttribute("data-count");
            if (n === null) {
                var m = toggleBtn.textContent.match(/Documents uploaded (\d+)/);
                n = m ? m[1] : "0";
                toggleBtn.setAttribute("data-count", n);
            }
            toggleBtn.textContent = "Documents uploaded " + n;
        }
        updateMessageInputPlaceholder();
        layoutChatDocsPanelForViewport();
    }
    window.addEventListener("resize", updateChatDocsToggleText);
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", updateChatDocsToggleText);
    } else {
        updateChatDocsToggleText();
    }
})();

/** Dismiss SEO footer strip; preference stored so it stays hidden on return visits */
(function initSeoFooterDismiss() {
    var STORAGE_KEY = "documind_seo_footer_hidden";
    function apply() {
        var footer = document.getElementById("siteSeoFooter");
        var btn = document.getElementById("siteSeoFooterClose");
        if (!footer || !btn) return;
        try {
            if (localStorage.getItem(STORAGE_KEY) === "1") {
                footer.style.display = "none";
                return;
            }
        } catch (e) {}
        btn.addEventListener("click", function () {
            try {
                localStorage.setItem(STORAGE_KEY, "1");
            } catch (e) {}
            footer.style.display = "none";
        });
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", apply);
    } else {
        apply();
    }
})();

/* ============================================================
   Voice Mode (ChatGPT-style fullscreen voice chat)
   - Browser-only: SpeechRecognition (STT) + speechSynthesis (TTS)
   - Uses existing sendMessage() → POST /chat/stream (same chat, same history,
     same document chunks / rules as typed messages).
   ============================================================ */
window.VoiceMode = (function () {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var hasTTS = typeof window.speechSynthesis !== "undefined";
    var recognition = null;
    var active = false;
    var listening = false;
    var muted = false;
    var awaitingReply = false;
    var preferredVoice = null;
    /** Single pending mic open — stacked safeStart() timers caused InvalidStateError and a dead mic. */
    var micRestartTimer = null;
    var micStartFailCount = 0;
    /** True when recognition.abort() was used to silence the mic before TTS — ignore onend transcript (speaker echo). */
    var discardRecognitionOnEnd = false;
    /** Normalized text of the last assistant TTS utterance — block STT submits that mostly repeat it (speaker bleed-through). */
    var lastAssistantSpokenNormalized = "";
    /** Ms to wait after TTS ends before opening the mic ( reduces hearing the tail of the speaker). */
    var POST_ASSISTANT_TTS_SILENCE_MS = 880;

    var LANG_LS_KEY = "documind_voice_lang";
    var currentLang = "en-US";
    try {
        var savedLang = localStorage.getItem(LANG_LS_KEY);
        if (savedLang === "en-US" || savedLang === "hi-IN") currentLang = savedLang;
    } catch (e) {}

    // ---------- Assistant TTS + barge-in (mic ON only while a chunk is playing + interruptArmed; OFF between chunks) ----------
    var speakSession = 0;             // increments each new speech; old chunks self-abort
    var currentSpokenText = "";       // full speak() text (anti-echo vs playback)
    var currentChunkSpokenText = ""; // currently playing chunk (tighter echo match)
    var isBotSpeaking = false;
    var interruptArmed = false;       // true while a speechSynthesis chunk is actively playing

    // Web Audio VAD
    var audioCtx = null;
    var micStream = null;
    var analyser = null;
    var vadBuf = null;
    var vadRaf = null;
    var vadLastTs = 0;
    var vadVoicedMs = 0;              // ms of continuous "above threshold"
    var vadSilenceMs = 0;
    var vadActive = false;            // true = real sustained speech happening NOW
    var vadThreshold = 0.05;          // calibrated each session
    var vadCalibrated = false;

    var TRIVIAL_WORDS = /^(uh|um+|hm+|ah|oh|ok(ay)?|yes|yeah|yep|no|nope|right|sure|cool|haan|hai|ji|achha|accha|theek|thik|han|nahi|nahin|haa)\.?\??$/i;

    function isTrivialUtterance(text) {
        var s = String(text || "").trim();
        if (!s) return true;
        if (s.length < 4) return true;
        if (TRIVIAL_WORDS.test(s)) return true;
        return false;
    }

    function looksLikeEcho(text) {
        var spokenFull = (currentSpokenText || "").toLowerCase();
        var spokenChunk = (currentChunkSpokenText || "").toLowerCase();
        if (!spokenFull && !spokenChunk) return false;
        var u = String(text || "").trim();
        if (!u) return true;
        var ut = u.toLowerCase();
        function against(spoken) {
            if (!spoken) return false;
            if (/[\u0900-\u097F]/.test(u)) {
                var head = ut.slice(0, Math.min(28, ut.length));
                if (head.length >= 10 && spoken.indexOf(head) !== -1) return true;
            }
            var words = ut.split(/\s+/).filter(Boolean);
            if (words.length < 2) return false;
            var matched = 0;
            for (var i = 0; i < words.length; i++) {
                if (words[i].length >= 3 && spoken.indexOf(words[i]) !== -1) matched++;
            }
            return words.length >= 2 && matched / words.length >= 0.72;
        }
        return against(spokenChunk) || against(spokenFull);
    }

    /** True interrupt while assistant speaks: mic energy + non-trivial text + not repeating bot lines. */
    function isRealInterrupt(text, isFinal) {
        if (!interruptArmed || !isBotSpeaking) return false;
        var s = String(text || "").trim();
        if (!s) return false;
        if (isTrivialUtterance(s)) return false;
        var words = s.split(/\s+/).filter(Boolean);
        var minWords = isFinal ? 2 : 3;
        var minChars = isFinal ? 10 : 14;
        if (words.length < minWords) return false;
        if (s.length < minChars) return false;
        if (looksLikeEcho(s)) return false;
        if (!vadCalibrated || !vadActive) return false;
        return true;
    }

    function normalizeForEchoCompare(s) {
        return String(s || "")
            .toLowerCase()
            .replace(/[\u00ab\u00bb«»]/g, "")
            .replace(/\s+/g, " ")
            .trim();
    }

    /** Drop transcripts that are mostly the assistant's last spoken reply (mic picked up speakers). */
    function transcriptLooksLikeAssistantPlaybackEcho(userT) {
        var u = normalizeForEchoCompare(userT);
        var ref = lastAssistantSpokenNormalized;
        if (!u || !ref || u.length < 14) return false;
        if (ref.indexOf(u) !== -1) return u.length >= 18 || u.length >= ref.length * 0.22;
        if (u.indexOf(ref.slice(0, Math.min(100, ref.length))) !== -1) return true;
        var words = u.split(" ").filter(function (w) {
            return w.length > 2;
        });
        if (words.length < 4) return false;
        var hit = 0;
        for (var i = 0; i < words.length; i++) {
            if (ref.indexOf(words[i]) !== -1) hit++;
        }
        if ((hit / words.length) >= 0.72) return true;
        if (/[\u0900-\u097F]/.test(userT)) {
            var head = u.slice(0, Math.min(36, u.length));
            if (head.length >= 14 && ref.indexOf(head) !== -1) return true;
        }
        return false;
    }

    function startVAD() {
        if (audioCtx || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
        try {
            navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
            }).then(function (stream) {
                micStream = stream;
                var Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return;
                audioCtx = new Ctx();
                var source = audioCtx.createMediaStreamSource(stream);
                analyser = audioCtx.createAnalyser();
                analyser.fftSize = 1024;
                analyser.smoothingTimeConstant = 0.55;
                source.connect(analyser);
                vadBuf = new Uint8Array(analyser.frequencyBinCount);

                // Calibrate ambient noise for ~700ms before arming VAD.
                var calStart = performance.now();
                var calSum = 0, calN = 0;
                function calTick() {
                    if (!analyser) return;
                    analyser.getByteTimeDomainData(vadBuf);
                    var s = 0;
                    for (var i = 0; i < vadBuf.length; i++) {
                        var v = (vadBuf[i] - 128) / 128;
                        s += v * v;
                    }
                    calSum += Math.sqrt(s / vadBuf.length);
                    calN++;
                    if (performance.now() - calStart < 700) {
                        requestAnimationFrame(calTick);
                    } else {
                        var ambient = calSum / Math.max(1, calN);
                        // Threshold: well above ambient, with a sane floor.
                        // Real human speech near a laptop mic typically RMS 0.08–0.25.
                        vadThreshold = Math.max(0.07, ambient * 3.5);
                        vadCalibrated = true;
                        vadLastTs = 0;
                        loop();
                    }
                }
                function loop() {
                    if (!audioCtx || !analyser) return;
                    analyser.getByteTimeDomainData(vadBuf);
                    var s = 0;
                    for (var i = 0; i < vadBuf.length; i++) {
                        var v = (vadBuf[i] - 128) / 128;
                        s += v * v;
                    }
                    var rms = Math.sqrt(s / vadBuf.length);
                    var now = performance.now();
                    var dt = vadLastTs ? Math.min(80, now - vadLastTs) : 16;
                    vadLastTs = now;
                    if (rms > vadThreshold) {
                        vadVoicedMs += dt;
                        vadSilenceMs = 0;
                        // require ~280ms of sustained energy → real speech, not a click/cough/echo blip
                        if (vadVoicedMs > 280) vadActive = true;
                    } else {
                        vadSilenceMs += dt;
                        if (vadSilenceMs > 220) {
                            vadVoicedMs = 0;
                            vadActive = false;
                        }
                    }
                    vadRaf = requestAnimationFrame(loop);
                }
                requestAnimationFrame(calTick);
            }).catch(function (err) {
                console.warn("VoiceMode: VAD getUserMedia denied/failed", err);
            });
        } catch (e) {
            console.warn("VoiceMode: VAD init failed", e);
        }
    }

    function stopVAD() {
        if (vadRaf) { try { cancelAnimationFrame(vadRaf); } catch (e) {} }
        vadRaf = null;
        analyser = null;
        vadBuf = null;
        vadVoicedMs = 0;
        vadSilenceMs = 0;
        vadActive = false;
        vadCalibrated = false;
        if (micStream) {
            try { micStream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
            micStream = null;
        }
        if (audioCtx) {
            try { audioCtx.close(); } catch (e) {}
            audioCtx = null;
        }
    }

    function interruptSpeech() {
        speakSession++;       // any in-flight chunks will see a stale id and abort
        isBotSpeaking = false;
        interruptArmed = false;
        currentSpokenText = "";
        currentChunkSpokenText = "";
        try { window.speechSynthesis.cancel(); } catch (e) {}
    }

    var GREETINGS_EN = [
        "Hi! I'm DocuMind. How can I help you today?",
        "Hello! What can I help you find in your documents?",
        "Hey there! Ask me anything about the documents you've uploaded.",
        "Hi! I'm ready when you are — what would you like to know?"
    ];
    var GREETINGS_HI = [
        "नमस्ते! मैं DocuMind हूँ। मैं आपकी कैसे मदद कर सकता हूँ?",
        "हैलो! आप अपने डॉक्युमेंट से क्या जानना चाहेंगे?",
        "नमस्कार! जो भी सवाल हो, अपने अपलोड किए हुए डॉक्युमेंट के बारे में पूछ सकते हैं।",
        "हाय! बताइए, क्या जानना चाहेंगे?"
    ];

    var STR = {
        listening: { "en-US": "Listening…", "hi-IN": "सुन रहा हूँ…" },
        speaking:  { "en-US": "Speaking…",  "hi-IN": "बोल रहा हूँ…" },
        thinking:  { "en-US": "Thinking…",  "hi-IN": "सोच रहा हूँ…" },
        tap_speak: { "en-US": "Tap to speak, or just talk…", "hi-IN": "बोलिए, मैं सुन रहा हूँ…" },
        muted:     { "en-US": "Mic muted. Tap the mic to unmute.", "hi-IN": "माइक म्यूट है। अनम्यूट करने के लिए टैप करें।" },
        no_catch:  { "en-US": "Didn't catch that — try again.", "hi-IN": "समझ नहीं आया — फिर से बोलिए।" },
        mic_err:   { "en-US": "Mic error. Tap the mic to try again.", "hi-IN": "माइक में दिक्कत है। फिर से कोशिश करें।" },
        mic_deny:  { "en-US": "Mic permission denied. Please allow microphone access.", "hi-IN": "माइक की अनुमति नहीं मिली। कृपया अनुमति दें।" },
        switched:  { "en-US": "Switched to English.", "hi-IN": "हिंदी पर स्विच किया गया।" },
        not_supp:  { "en-US": "Speech input isn't supported in this browser. Type instead, or use Chrome/Edge.", "hi-IN": "इस ब्राउज़र में वॉइस इनपुट सपोर्ट नहीं है। Chrome या Edge इस्तेमाल करें।" },
        couldnt:   { "en-US": "Couldn't send. Tap × to close.", "hi-IN": "भेज नहीं पाया। बंद करने के लिए × दबाएँ।" },
        error:     { "en-US": "Something went wrong.", "hi-IN": "कुछ गड़बड़ हो गई।" }
    };

    function t(key) {
        var bag = STR[key] || {};
        return bag[currentLang] || bag["en-US"] || "";
    }

    function el(id) { return document.getElementById(id); }

    function clearMicRestartTimer() {
        if (micRestartTimer) {
            clearTimeout(micRestartTimer);
            micRestartTimer = null;
        }
    }

    /**
     * If /chat/stream never settled (hang) or the promise chain skipped handlers, awaitingReply
     * stays true and the mic never opens again for any language.
     */
    function recoverIfStuckAwaitingReply() {
        if (!active || !awaitingReply) return;
        awaitingReply = false;
        setOrbState("idle");
        setStatus(t("tap_speak"));
        if (!muted) safeStart(350);
    }

    function setOrbState(state) {
        var orb = el("voiceOrb");
        if (orb) orb.setAttribute("data-state", state);
    }

    function setStatus(text) {
        var s = el("voiceStatusText");
        if (s) s.textContent = text;
    }

    function detectScriptLang(text) {
        return /[\u0900-\u097F]/.test(text || "") ? "hi-IN" : "en-US";
    }

    function pickVoiceForLang(lang) {
        if (!hasTTS) return null;
        var voices = window.speechSynthesis.getVoices() || [];
        if (!voices.length) return null;
        function score(v) {
            var n = (v.name || "").toLowerCase();
            var vl = (v.lang || "").toLowerCase();
            var s = 0;
            if (/natural|neural|premium|enhanced|online/i.test(n)) s += 120;
            if (/compact|novelty|robot/i.test(n)) s -= 70;
            if (lang === "hi-IN") {
                if (/^hi(-|_)/.test(vl)) s += 220;
                if (/microsoft/i.test(n) && /(swara|madhur|prabhat|kavya|kunal|rehaan|ananya|aarav|hemant|heera|kalpana)/i.test(n)) s += 90;
                if (/google/i.test(n) && /(hindi|हिन्दी|हिंदी)/i.test(n)) s += 90;
                if (/hindi/i.test(n)) s += 40;
            } else {
                if (/^en(-|_)/.test(vl)) s += 100;
                if (/^en-us|^en_us/.test(vl)) s += 25;
                if (/microsoft/i.test(n) && /(aria|jenny|guy|michelle|sonia|ashley|ryan|olivia|emma)/i.test(n)) s += 70;
                if (/google/i.test(n) && /(english.*female|us english|uk english)/i.test(n)) s += 65;
                if (/samantha|karen|daniel|zira|hazel|alex/i.test(n)) s += 55;
            }
            return s;
        }
        var best = null;
        var bestScore = -1;
        for (var i = 0; i < voices.length; i++) {
            var sc = score(voices[i]);
            if (sc > bestScore) {
                bestScore = sc;
                best = voices[i];
            }
        }
        return best || voices[0];
    }

    function pickVoice() {
        return pickVoiceForLang(currentLang);
    }

    function refreshVoices() {
        if (!hasTTS) return;
        preferredVoice = pickVoiceForLang(currentLang);
    }

    /** Split reply into short phrases for calmer, more natural pacing (browser TTS).
     *  Handles English (.!?) and Hindi danda (।) sentence terminators. */
    function splitForSpeech(text) {
        var src = String(text || "").replace(/\s+/g, " ").trim();
        if (!src) return [];
        if (src.length < 100) return [src];
        var chunks = src.match(/[^.!?।]+[.!?।]+|[^.!?।]+$/g);
        if (!chunks || chunks.length <= 1) return [src];
        var out = [];
        for (var i = 0; i < chunks.length; i++) {
            var c = chunks[i].trim();
            if (c) out.push(c);
        }
        return out.length ? out : [src];
    }

    function ensureRecognition() {
        if (!SR) return null;
        if (recognition) return recognition;
        recognition = new SR();
        recognition.lang = currentLang;
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        var lastFinal = "";
        /** Last live transcript (final + interim). Some locales leave the tail non-final on onend — use as fallback. */
        var lastShownForSubmit = "";

        recognition.onstart = function () {
            listening = true;
            micStartFailCount = 0;
            setOrbState("listening");
            setStatus(t("listening"));
        };
        recognition.onresult = function (e) {
            var interim = "";
            lastFinal = "";
            // Sum finals from ALL segments — not only from resultIndex. Hindi (hi-IN) often
            // emits multiple finals across events; newer events may start at resultIndex > 0,
            // and skipping earlier indices leaves lastFinal empty on onend → no submit / no reply.
            for (var i = 0; i < e.results.length; i++) {
                var r = e.results[i];
                if (r.isFinal) lastFinal += r[0].transcript;
                else interim += r[0].transcript;
            }
            var shown = (lastFinal + interim).trim();
            if (shown) lastShownForSubmit = shown;

            if (isBotSpeaking && interruptArmed && shown) {
                if (isRealInterrupt(shown, !!lastFinal)) {
                    interruptSpeech();
                    setOrbState("listening");
                    setStatus(t("listening"));
                }
            }

            if (shown) setStatus("\u201C" + shown + "\u201D");
        };
        recognition.onerror = function (ev) {
            listening = false;
            if (ev && (ev.error === "no-speech" || ev.error === "aborted")) {
                if (discardRecognitionOnEnd) return;
                if (isBotSpeaking) {
                    if (interruptArmed && active && !muted && !awaitingReply) safeStart(280);
                    return;
                }
                if (active && !muted && !awaitingReply) {
                    setStatus(t("no_catch"));
                    safeStart(800);
                }
                return;
            }
            if (ev && ev.error === "not-allowed") {
                setStatus(t("mic_deny"));
                setOrbState("muted");
                return;
            }
            setStatus(t("mic_err"));
            setOrbState("idle");
        };
        recognition.onend = function () {
            listening = false;
            if (!active) return;
            // Prefer lastShownForSubmit: it matches what the user saw and includes interim when the engine
            // ends the session before marking the last segment final (common on hi-IN).
            var transcript = (lastShownForSubmit || lastFinal || "").trim();
            lastFinal = "";
            lastShownForSubmit = "";
            // Chrome/Chromium often stops accepting start() on the same instance after many sessions;
            // always drop the ended instance so the next listen cycle gets a fresh recognizer.
            recognition = null;
            if (discardRecognitionOnEnd) {
                discardRecognitionOnEnd = false;
                return;
            }
            if (transcript) {
                submitTranscript(transcript);
            } else if (!awaitingReply && !muted && !isBotSpeaking) {
                safeStart(400);
            }
        };
        return recognition;
    }

    function silenceMicBeforeAssistantSpeech() {
        clearMicRestartTimer();
        if (recognition) {
            discardRecognitionOnEnd = true;
            try { recognition.abort(); } catch (e) {
                discardRecognitionOnEnd = false;
            }
            recognition = null;
        }
        listening = false;
    }

    function safeStart(delayMs) {
        if (!active || muted || awaitingReply) return;
        // Mic during assistant speech only while a chunk is actively playing (not in cross-chunk gaps).
        if (isBotSpeaking && !interruptArmed) return;
        clearMicRestartTimer();
        micRestartTimer = setTimeout(function () {
            micRestartTimer = null;
            if (!active || muted || awaitingReply) return;
            if (isBotSpeaking && !interruptArmed) return;
            try {
                ensureRecognition();
                if (recognition && !listening) recognition.start();
            } catch (e) {
                console.warn("Voice: recognition.start() failed", e);
                recognition = null;
                listening = false;
                if (
                    micStartFailCount < 6 &&
                    active &&
                    !muted &&
                    !awaitingReply &&
                    !(isBotSpeaking && !interruptArmed)
                ) {
                    micStartFailCount++;
                    safeStart(450);
                }
            }
        }, delayMs || 0);
    }

    function stopListening() {
        if (recognition && listening) {
            try { recognition.stop(); } catch (e) {}
        }
        listening = false;
    }

    function speak(text, onDone) {
        if (!hasTTS || !text) {
            if (onDone) onDone();
            return;
        }
        try { window.speechSynthesis.cancel(); } catch (e) {}
        var clean = String(text).replace(/[\u2022\u2023\u25E6\*\#`>_]/g, "").replace(/\s+/g, " ").trim();
        if (!clean) { if (onDone) onDone(); return; }

        silenceMicBeforeAssistantSpeech();

        var chunks = splitForSpeech(clean);
        var idx = 0;
        var session = ++speakSession;
        currentSpokenText = clean;
        currentChunkSpokenText = "";
        lastAssistantSpokenNormalized = normalizeForEchoCompare(clean);
        isBotSpeaking = true;

        function finish() {
            // Only finish when this speak() session is still current (avoid onDone after barge-in / interruptSpeech).
            if (session !== speakSession) return;
            isBotSpeaking = false;
            interruptArmed = false;
            currentSpokenText = "";
            currentChunkSpokenText = "";
            if (onDone) onDone();
        }

        function speakChunk() {
            if (!active || session !== speakSession) {
                return;
            }
            if (idx >= chunks.length) {
                finish();
                return;
            }
            var chunkText = chunks[idx];
            currentChunkSpokenText = chunkText;
            var chunkLang = detectScriptLang(chunkText);
            var u = new SpeechSynthesisUtterance(chunkText);
            u.lang = chunkLang;
            if (chunkLang === "hi-IN") {
                u.rate = 0.96;
                u.pitch = 1.0;
            } else {
                u.rate = 0.92;
                u.pitch = 0.98;
            }
            u.volume = 1;
            var v = pickVoiceForLang(chunkLang);
            if (v) u.voice = v;

            setOrbState("speaking");
            setStatus(t("speaking"));

            u.onstart = function () {
                if (session !== speakSession) return;
                interruptArmed = true;
                vadVoicedMs = 0;
                vadSilenceMs = 0;
                vadActive = false;
                if (!muted && !awaitingReply) safeStart(220);
            };
            function closeMicBetweenChunks() {
                interruptArmed = false;
                clearMicRestartTimer();
                if (recognition) {
                    discardRecognitionOnEnd = true;
                    try { recognition.abort(); } catch (e) {
                        discardRecognitionOnEnd = false;
                    }
                    recognition = null;
                }
                listening = false;
            }

            u.onend = function () {
                if (session !== speakSession) return;
                closeMicBetweenChunks();
                idx++;
                if (idx < chunks.length) {
                    setTimeout(speakChunk, 140);
                } else {
                    finish();
                }
            };
            u.onerror = function () {
                if (session !== speakSession) return;
                closeMicBetweenChunks();
                idx++;
                if (idx < chunks.length) {
                    setTimeout(speakChunk, 80);
                } else {
                    finish();
                }
            };
            try {
                window.speechSynthesis.speak(u);
            } catch (e) {
                finish();
            }
        }

        speakChunk();
    }

    /** Voice-command language switch: lets the user say "talk in hindi" / "english mein baat karo"
     *  to flip the recognizer + voice + UI pill, without sending the command to the LLM. */
    var SWITCH_TO_HI_PATTERNS = [
        /\b(switch|change|set|use)\s+(to\s+)?hindi\b/i,
        /\b(speak|talk|reply|answer|say|chat|respond)\s+(in\s+)?hindi\b/i,
        /\bhindi\s+(me(in)?|main)\s+(baat|bolo|bol|baat\s*kar(o|en|ein|ungi|unga)|reply|answer|jawab)\b/i,
        /\b(can\s+you|please|plz|pls)?\s*(speak|talk|reply)\s+hindi\b/i,
        /\bhindi\s+(please|plz|pls)\b/i,
        /\bhindi\s+mode\b/i,
        /\b(turn|switch)\s+on\s+hindi\b/i,
        // Do not include जवाब/reply here — phrases like "हिंदी में जवाब दीजिए" are real questions.
        /हिंदी\s*(में|me|mein|main)?\s*(बात|बोलो|बोल)\b/,
        /हिन्दी\s*(में|me|mein|main)?\s*(बात|बोलो|बोल)\b/
    ];
    /** English first in intentSwitchLang — hi-IN STT often drops the word "english", so Devanagari/Hinglish patterns matter. */
    var SWITCH_TO_EN_PATTERNS = [
        /\b(switch|change|set|use)\s+(to\s+)?english\b/i,
        /\b(speak|talk|reply|answer|say|chat|respond)\s+(in\s+)?english\b/i,
        /\benglish\s+(me(in)?|main)\s+(baat|bolo|bol|baat\s*kar(o|en|ein|ungi|unga)|reply|answer|jawab)\b/i,
        /\b(can\s+you|please|plz|pls)?\s*(speak|talk|reply)\s+english\b/i,
        /\benglish\s+(please|plz|pls)\b/i,
        /\benglish\s+mode\b/i,
        /\b(turn|switch)\s+on\s+english\b/i,
        /\bangrezi\s+(me(in)?|main)\s+(baat|bolo|bol)/i,
        /\b(let'?s|let\s+us)\s+(talk|speak)\s+(in\s+)?english\b/i,
        /(अंग्रेज़ी|अंग्रेजी|इंग्लिश)\s*(में|मे|me|mein|main)?\s*(बात|बोलो|बोल|करो|कीजिए|करें)\b/,
        /(अंग्रेज़ी|अंग्रेजी|इंग्लिश)\s*(में|मे)\s*$/,
        /^[\s]*(अंग्रेज़ी|अंग्रेजी|इंग्लिश)\s*(में|मे)/,
        /इंग्लिश\s*(में|मे)?\s*(बोलो|बात|करो)\b/,
        /प्लीज\s*.*(इंग्लिश|अंग्रेज़ी|अंग्रेजी)/i,
        /कृपया\s*.*(इंग्लिश|अंग्रेज़ी|अंग्रेजी)/
    ];

    /** hi-IN mic often mistranscribes — catch short intents with english + an action cue. */
    function looseEnglishSwitchIntent(s) {
        var t = String(s || "").trim();
        if (!t || t.length > 96) return false;
        var wants =
            /\benglish\b|\bangrezi\b|\bangrejii\b/i.test(t) ||
            /अंग्रेज़ी|अंग्रेजी|इंग्लिश/.test(t);
        if (!wants) return false;
        var cue =
            /\b(speak|talk|say|switch|change|use|reply|answer|please|pls|plz)\b/i.test(t) ||
            /(बोलो|बात|करो|कीजिए|में|मे|switch|बदलो)/i.test(t);
        return cue;
    }

    function intentSwitchLang(text) {
        var raw = String(text || "").trim();
        if (!raw) return null;
        if (raw.length > 120) return null;
        var segments = raw.split(/\s*[।!?\.]+\s*|\n+/);
        var tryList = [raw];
        for (var si = 0; si < segments.length; si++) {
            var seg = segments[si].trim();
            if (seg && tryList.indexOf(seg) === -1) tryList.push(seg);
        }
        var ti;
        for (ti = 0; ti < tryList.length; ti++) {
            var s = tryList[ti];
            if (!s || s.length > 80) continue;
            var i;
            for (i = 0; i < SWITCH_TO_EN_PATTERNS.length; i++) {
                if (SWITCH_TO_EN_PATTERNS[i].test(s)) return "en-US";
            }
            if (looseEnglishSwitchIntent(s)) return "en-US";
            for (i = 0; i < SWITCH_TO_HI_PATTERNS.length; i++) {
                if (SWITCH_TO_HI_PATTERNS[i].test(s)) return "hi-IN";
            }
        }
        return null;
    }

    var ACK_HI = [
        "ठीक है, अब मैं हिंदी में बात करूँगी।",
        "बिल्कुल! अब हिंदी में बात करते हैं।",
        "ओके, हिंदी मोड चालू कर दिया।",
        "जी हाँ, अब आगे की बातचीत हिंदी में होगी।"
    ];
    var ACK_EN = [
        "Sure, I'll speak in English now.",
        "Got it — switching to English.",
        "Okay, English it is. What would you like to ask?",
        "Done — we'll continue in English."
    ];

    function applyLangCommand(newLang) {
        setLang(newLang);
        syncLangButtons();
        var pool = newLang === "hi-IN" ? ACK_HI : ACK_EN;
        var ack = pool[Math.floor(Math.random() * pool.length)];
        interruptSpeech();
        if (recognition) {
            discardRecognitionOnEnd = true;
            try { recognition.abort(); } catch (e) { discardRecognitionOnEnd = false; }
            recognition = null;
        }
        listening = false;
        awaitingReply = true;
        setOrbState("speaking");
        setStatus(ack);
        speak(ack, function () {
            awaitingReply = false;
            if (!active) return;
            syncLangButtons();
            setOrbState("idle");
            setStatus(t("listening"));
            safeStart(POST_ASSISTANT_TTS_SILENCE_MS);
        });
    }

    function submitTranscript(text) {
        var newLang = intentSwitchLang(text);
        // Only treat as a voice command when switching *to* another language. Same-language "switch"
        // matches (e.g. हिंदी में जवाब…) must still go to the model; applying ack here drops the question.
        if (newLang && newLang !== currentLang) {
            applyLangCommand(newLang);
            return;
        }
        if (transcriptLooksLikeAssistantPlaybackEcho(text)) {
            setOrbState("idle");
            setStatus(t("tap_speak"));
            if (!muted) safeStart(POST_ASSISTANT_TTS_SILENCE_MS);
            return;
        }
        var input = el("messageInput");
        if (!input) return;
        input.value = text;
        awaitingReply = true;
        setOrbState("thinking");
        setStatus(t("thinking"));
        try {
            sendMessage();
        } catch (e) {
            console.error(e);
            awaitingReply = false;
            setStatus(t("couldnt"));
        }
    }

    function handleAssistantReply(text) {
        awaitingReply = false;
        if (!active) return;
        speak(text, function () {
            if (!active) return;
            setOrbState("idle");
            setStatus(t("tap_speak"));
            if (!muted) safeStart(POST_ASSISTANT_TTS_SILENCE_MS);
        });
    }

    function handleError(msg) {
        awaitingReply = false;
        if (!active) return;
        setOrbState("idle");
        setStatus(msg || t("error"));
        safeStart(800);
    }

    function startGreeting() {
        if (!active) return;
        if (hasTTS) refreshVoices();
        var pool = currentLang === "hi-IN" ? GREETINGS_HI : GREETINGS_EN;
        var greeting = pool[Math.floor(Math.random() * pool.length)];
        setStatus(greeting);
        speak(greeting, function () {
            if (!active) return;
            if (!SR) {
                setStatus(t("not_supp"));
                return;
            }
            setOrbState("idle");
            setStatus(t("listening"));
            safeStart(POST_ASSISTANT_TTS_SILENCE_MS);
        });
    }

    function syncLangButtons() {
        var btns = document.querySelectorAll(".voice-lang-btn");
        for (var i = 0; i < btns.length; i++) {
            var b = btns[i];
            var on = b.getAttribute("data-lang") === currentLang;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-checked", on ? "true" : "false");
        }
    }

    function setLang(lang) {
        if (lang !== "en-US" && lang !== "hi-IN") return;
        if (lang === currentLang) {
            syncLangButtons();
            return;
        }
        currentLang = lang;
        try { localStorage.setItem(LANG_LS_KEY, lang); } catch (e) {}
        syncLangButtons();

        try { window.speechSynthesis.cancel(); } catch (e) {}
        if (recognition) {
            discardRecognitionOnEnd = true;
            try { recognition.abort(); } catch (e) { discardRecognitionOnEnd = false; }
            recognition = null;
        }
        listening = false;
        preferredVoice = null;
        refreshVoices();

        if (active) {
            setStatus(t("switched"));
            if (!awaitingReply && !muted && !isBotSpeaking) safeStart(450);
        }
    }

    function open() {
        if (active) return;
        if (!SR && !hasTTS) {
            alert("Voice mode isn't supported in this browser. Try Chrome, Edge, or Safari.");
            return;
        }
        var overlay = el("voiceOverlay");
        if (!overlay) return;
        overlay.classList.add("is-open");
        overlay.setAttribute("aria-hidden", "false");
        active = true;
        muted = false;
        awaitingReply = false;
        micStartFailCount = 0;
        lastAssistantSpokenNormalized = "";
        clearMicRestartTimer();
        setOrbState("idle");
        syncLangButtons();
        startVAD();
        var muteBtn = el("voiceMuteBtn");
        if (muteBtn) muteBtn.classList.remove("is-muted");

        if (hasTTS && window.speechSynthesis.getVoices().length === 0) {
            var started = false;
            function begin() {
                if (started || !active) return;
                started = true;
                window.speechSynthesis.removeEventListener("voiceschanged", begin);
                startGreeting();
            }
            window.speechSynthesis.addEventListener("voiceschanged", begin);
            setTimeout(begin, 400);
        } else {
            startGreeting();
        }
    }

    function close() {
        if (!active) return;
        active = false;
        awaitingReply = false;
        listening = false;
        micStartFailCount = 0;
        clearMicRestartTimer();
        interruptSpeech();
        try { if (recognition) recognition.abort(); } catch (e) {}
        recognition = null;
        stopVAD();
        var overlay = el("voiceOverlay");
        if (overlay) {
            overlay.classList.remove("is-open");
            overlay.setAttribute("aria-hidden", "true");
        }
        setOrbState("idle");
    }

    function toggleMute() {
        muted = !muted;
        var btn = el("voiceMuteBtn");
        if (btn) btn.classList.toggle("is-muted", muted);
        if (muted) {
            stopListening();
            setOrbState("muted");
            setStatus(t("muted"));
        } else {
            setOrbState("idle");
            setStatus(t("listening"));
            safeStart(150);
        }
    }

    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && active) close();
    });

    return {
        open: open,
        close: close,
        toggleMute: toggleMute,
        setLang: setLang,
        getLang: function () { return currentLang; },
        isActive: function () { return active; },
        handleAssistantReply: handleAssistantReply,
        handleError: handleError,
        recoverIfStuckAwaitingReply: recoverIfStuckAwaitingReply
    };
})();

function openVoiceMode() {
    if (window.VoiceMode) window.VoiceMode.open();
}
function closeVoiceMode() {
    if (window.VoiceMode) window.VoiceMode.close();
}
function toggleVoiceMute() {
    if (window.VoiceMode) window.VoiceMode.toggleMute();
}
function setVoiceLang(lang) {
    if (window.VoiceMode) window.VoiceMode.setLang(lang);
}