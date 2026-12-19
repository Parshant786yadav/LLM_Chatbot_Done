(function () {
    var API_BASE = window.location.origin;
    var PUBLIC_DOCS_BASE = "https://documind.parshant.site";
    var userEmail = "";
    var loginMode = "personal";
    var chatIdByName = {};
    var chatNames = [];
    var cachedKeys = [];
    var activeLang = "curl";
    var toastTimer = null;

    function showToast(msg) {
        var el = document.getElementById("akToast");
        if (!el) return;
        el.textContent = msg;
        el.classList.add("is-visible");
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            el.classList.remove("is-visible");
        }, 2800);
    }

    function getChatNameById(cid) {
        if (cid == null) return "";
        var target = Number(cid);
        var names = Object.keys(chatIdByName);
        for (var i = 0; i < names.length; i++) {
            if (Number(chatIdByName[names[i]]) === target) return names[i];
        }
        return "Chat #" + cid;
    }

    function populateScopeSelect() {
        var sel = document.getElementById("akScopeSelect");
        if (!sel) return;
        var prev = sel.value;
        sel.innerHTML = "";

        var optGlobal = document.createElement("option");
        optGlobal.value = "__global__";
        optGlobal.textContent = "Global Documents (all global PDFs)";
        sel.appendChild(optGlobal);

        chatNames.forEach(function (name) {
            var opt = document.createElement("option");
            opt.value = name;
            opt.textContent = "Chat: " + name;
            sel.appendChild(opt);
        });

        if (prev && Array.prototype.some.call(sel.options, function (o) { return o.value === prev; })) {
            sel.value = prev;
        } else {
            sel.value = "__global__";
        }
    }

    function formatDateTime(iso) {
        if (!iso) return "";
        try {
            var d = new Date(iso);
            if (isNaN(d.getTime())) return String(iso);
            return d.toLocaleString(undefined, {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit"
            });
        } catch (e) {
            return String(iso);
        }
    }

    function renderKeysList() {
        var ul = document.getElementById("akKeysList");
        var badge = document.getElementById("akCountBadge");
        var activeCount = cachedKeys.filter(function (k) { return !k.revoked_at; }).length;
        if (badge) badge.textContent = activeCount + " active";
        if (!ul) return;
        ul.removeAttribute("aria-busy");
        ul.innerHTML = "";

        if (!cachedKeys.length) {
            var empty = document.createElement("li");
            empty.className = "ak-empty";
            empty.textContent = "No API keys created yet. Select Global Documents or a chat on the left to create one.";
            ul.appendChild(empty);
            return;
        }

        cachedKeys.forEach(function (k) {
            var isRevoked = !!k.revoked_at;
            var li = document.createElement("li");
            li.className = "ak-key-item" + (isRevoked ? " ak-key-item--revoked" : "");

            var info = document.createElement("div");
            info.className = "ak-key-info";

            var topRow = document.createElement("div");
            topRow.className = "ak-key-top";

            var isGlobal = k.scope === "global";
            var scopeBadge = document.createElement("span");
            scopeBadge.className = "ak-scope-badge " + (isGlobal ? "ak-scope-badge--global" : "ak-scope-badge--chat");
            scopeBadge.textContent = isGlobal ? "Global Documents" : ("Chat: " + getChatNameById(k.chat_id));

            var meta = document.createElement("span");
            meta.className = "ak-key-meta";
            meta.textContent = (k.label ? k.label + " · " : "") + (k.key_hint || "dm_••••");

            topRow.appendChild(scopeBadge);
            topRow.appendChild(meta);
            info.appendChild(topRow);

            var dates = document.createElement("div");
            dates.className = "ak-key-dates";
            var createdTxt = k.created_at ? ("Created: " + formatDateTime(k.created_at)) : "";
            var revokedTxt = isRevoked ? ("Revoked: " + formatDateTime(k.revoked_at)) : "";
            dates.textContent = [createdTxt, revokedTxt].filter(Boolean).join("  ·  ");
            if (dates.textContent) info.appendChild(dates);

            li.appendChild(info);

            if (isRevoked) {
                var statusBadge = document.createElement("span");
                statusBadge.className = "ak-revoked-badge";
                statusBadge.textContent = "Revoked";
                li.appendChild(statusBadge);
            } else {
                var btn = document.createElement("button");
                btn.type = "button";
                btn.className = "ak-revoke-btn";
                btn.textContent = "Revoke";
                btn.onclick = function () { revokePageApiKey(k.id); };
                li.appendChild(btn);
            }
            ul.appendChild(li);
        });
    }

    async function loadWorkspace() {
        try {
            var res = await fetch(
                API_BASE + "/api/workspace?email=" + encodeURIComponent(userEmail) + "&mode=personal"
            );
            var data = await res.json().catch(function () { return {}; });
            chatIdByName = {};
            chatNames = [];
            (data.chats || []).forEach(function (c) {
                var nm = typeof c === "string" ? c : c.name;
                var cid = typeof c === "object" && c ? c.id : null;
                if (nm) {
                    chatNames.push(nm);
                    if (cid != null) chatIdByName[nm] = cid;
                }
            });
            cachedKeys = data.api_keys || [];
            populateScopeSelect();
            renderKeysList();
        } catch (e) {
            console.error("Failed to load workspace for API keys:", e);
            showToast("Could not load chats or API keys.");
        }
    }

    window.createPageApiKey = async function () {
        if (!userEmail || loginMode !== "personal") return;
        var sel = document.getElementById("akScopeSelect");
        var labelIn = document.getElementById("akLabelInput");
        var revealBox = document.getElementById("akRevealBox");
        var revealCode = document.getElementById("akRevealCode");
        var createBtn = document.getElementById("akCreateBtn");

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
                showToast((data.detail && (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail))) || "Could not create key.");
                return;
            }
            if (revealBox && revealCode) {
                revealCode.textContent = data.api_key || "";
                revealBox.style.display = "block";
            }
            if (labelIn) labelIn.value = "";
            await loadWorkspace();
            showToast(isGlobal ? "Global API key created." : ("API key created for " + scopeVal + "."));
        } catch (e) {
            console.error(e);
            showToast("Could not create API key.");
        } finally {
            if (createBtn) {
                createBtn.disabled = false;
                createBtn.textContent = "Create API key";
            }
        }
    };

    async function revokePageApiKey(keyId) {
        if (!userEmail) return;
        if (!window.confirm("Revoke this API key? Any app using it will stop working immediately.")) return;
        try {
            var res = await fetch(API_BASE + "/api-keys/revoke", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: userEmail, key_id: keyId })
            });
            var data = await res.json().catch(function () { return {}; });
            if (!res.ok) {
                showToast(data.detail || "Could not revoke key.");
                return;
            }
            await loadWorkspace();
            showToast("API key revoked.");
        } catch (e) {
            console.error(e);
            showToast("Could not revoke key.");
        }
    }

    window.copyPageRevealedKey = function () {
        var code = document.getElementById("akRevealCode");
        if (!code || !code.textContent) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code.textContent).then(function () {
                showToast("API key copied to clipboard.");
            });
        }
    };

    function getSnippets() {
        var base = PUBLIC_DOCS_BASE;
        return {
            curl:
                'curl -X POST "' + base + '/api/v1/chat" \\\n' +
                '  -H "Authorization: Bearer YOUR_API_KEY" \\\n' +
                '  -H "Content-Type: application/json" \\\n' +
                '  -d \'{\n' +
                '    "message": "Summarize the uploaded document",\n' +
                '    "history": []\n' +
                '  }\'',
            js:
                'const res = await fetch("' + base + '/api/v1/chat", {\n' +
                '  method: "POST",\n' +
                '  headers: {\n' +
                '    "Authorization": "Bearer YOUR_API_KEY",\n' +
                '    "Content-Type": "application/json"\n' +
                '  },\n' +
                '  body: JSON.stringify({\n' +
                '    message: "What is the refund policy?",\n' +
                '    history: []\n' +
                '  })\n' +
                '});\n' +
                'const data = await res.json();\n' +
                'console.log(data.reply);',
            python:
                'import requests\n\n' +
                'res = requests.post(\n' +
                '    "' + base + '/api/v1/chat",\n' +
                '    headers={"Authorization": "Bearer YOUR_API_KEY"},\n' +
                '    json={\n' +
                '        "message": "What are the key points?",\n' +
                '        "history": []\n' +
                '    },\n' +
                '    timeout=30,\n' +
                ')\n' +
                'print(res.json()["reply"])',
            stream:
                'const res = await fetch("' + base + '/api/v1/chat/stream", {\n' +
                '  method: "POST",\n' +
                '  headers: {\n' +
                '    "Authorization": "Bearer YOUR_API_KEY",\n' +
                '    "Content-Type": "application/json"\n' +
                '  },\n' +
                '  body: JSON.stringify({ message: "Explain this in simple words" })\n' +
                '});\n\n' +
                'const reader = res.body.getReader();\n' +
                'const decoder = new TextDecoder();\n' +
                'while (true) {\n' +
                '  const { done, value } = await reader.read();\n' +
                '  if (done) break;\n' +
                '  console.log(decoder.decode(value));\n' +
                '}'
        };
    }

    window.switchCodeTab = function (lang) {
        activeLang = lang;
        document.querySelectorAll(".ak-tab").forEach(function (t) {
            var isMatch = t.getAttribute("data-lang") === lang;
            t.classList.toggle("is-active", isMatch);
            t.setAttribute("aria-selected", isMatch ? "true" : "false");
        });
        var block = document.getElementById("akCodeBlock");
        if (block) block.textContent = getSnippets()[lang] || "";
    };

    window.copyActiveCodeSnippet = function () {
        var block = document.getElementById("akCodeBlock");
        if (!block || !block.textContent) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(block.textContent).then(function () {
                showToast("Code snippet copied.");
            });
        }
    };

    document.addEventListener("DOMContentLoaded", function () {
        var restEl = document.getElementById("akRestEndpoint");
        var streamEl = document.getElementById("akStreamEndpoint");
        if (restEl) restEl.textContent = PUBLIC_DOCS_BASE + "/api/v1/chat";
        if (streamEl) streamEl.textContent = PUBLIC_DOCS_BASE + "/api/v1/chat/stream";
        switchCodeTab("curl");

        try {
            userEmail = (localStorage.getItem("userEmail") || "").trim();
            loginMode = (localStorage.getItem("loginMode") || "personal").trim().toLowerCase();
        } catch (e) {}

        var authNotice = document.getElementById("akAuthNotice");
        var workspace = document.getElementById("akWorkspace");
        if (userEmail) {
            var cfEmail = document.getElementById("ak-cf-email");
            if (cfEmail && !cfEmail.value) cfEmail.value = userEmail;
        }
        setupInlineContactForm();

        if (!userEmail || loginMode !== "personal") {
            if (authNotice) authNotice.style.display = "block";
            if (workspace) workspace.style.display = "none";
            return;
        }
        if (authNotice) authNotice.style.display = "none";
        if (workspace) workspace.style.display = "block";
        loadWorkspace();
    });

    function setupInlineContactForm() {
        var form = document.getElementById("akContactForm");
        var btn = document.getElementById("ak-cf-submit");
        if (!form || !btn) return;

        form.addEventListener("submit", async function (e) {
            e.preventDefault();
            var name = (document.getElementById("ak-cf-name").value || "").trim();
            var email = (document.getElementById("ak-cf-email").value || "").trim();
            var category = (document.getElementById("ak-cf-category").value || "").trim();
            var message = (document.getElementById("ak-cf-message").value || "").trim();

            if (name.length < 2) { showToast("Please enter your name."); return; }
            if (!email.includes("@")) { showToast("Please enter a valid email."); return; }
            if (!category) { showToast("Please choose a topic."); return; }
            if (message.length < 10) { showToast("Please write at least 10 characters in your message."); return; }

            btn.disabled = true;
            btn.textContent = "Sending...";
            try {
                var res = await fetch(API_BASE + "/api/contact", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name: name, email: email, category: category, message: message })
                });
                var data = await res.json().catch(function () { return {}; });
                if (!res.ok) {
                    var errMsg = typeof data.detail === "string"
                        ? data.detail
                        : (Array.isArray(data.detail) ? data.detail.map(function (d) { return d.msg || d; }).join(" ") : "Something went wrong. Please try again.");
                    showToast(errMsg || "Something went wrong.");
                    return;
                }
                showToast("Thanks! Your message was sent — our team will reply within 24–48 hours.");
                form.reset();
                if (userEmail) {
                    var cfEmail = document.getElementById("ak-cf-email");
                    if (cfEmail) cfEmail.value = userEmail;
                }
            } catch (err) {
                console.error(err);
                showToast("Network error. Check your connection and try again.");
            } finally {
                btn.disabled = false;
                btn.textContent = "Send message";
            }
        });
    }
})();
