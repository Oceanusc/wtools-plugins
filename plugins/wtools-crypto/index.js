"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const api = window.wtools;
  const C = window.CryptoTools;
  const encoder = new TextEncoder();
  const algorithms = { password: "AES-256-GCM", aes: "AES", des: "DES", tripledes: "3DES", rsa: "RSA-OAEP / SHA-256" };
  const commands = {
    password: ["加解密助手", "加解密", "加密", "解密", "AES 密码", "AES-GCM", "crypto", "jjm"],
    aes: ["AES", "AES 加密", "AES 解密"], des: ["DES", "DES 加密", "DES 解密"],
    tripledes: ["3DES", "TripleDES", "3DES 加密", "3DES 解密"],
    rsa: ["RSA", "RSA 加密", "RSA 解密", "RSA 密钥"]
  };
  let decrypt = false, busy = false, hasResult = false, revision = 0;
  let keyFormat = "hex", theme = "system";

  function notice(message = "", error = false) {
    $("status").textContent = message;
    $("status").classList.toggle("error", error);
  }

  function invalidate() {
    revision++;
    hasResult = false;
    $("output").value = "";
    $("copy-result").disabled = true;
    $("reuse").disabled = true;
    notice();
  }

  function render() {
    const algorithm = $("algorithm").value;
    const block = ["aes", "des", "tripledes"].includes(algorithm);
    $("password-settings").hidden = algorithm !== "password";
    $("block-settings").hidden = !block;
    $("rsa-settings").hidden = algorithm !== "rsa";
    $("format-field").hidden = algorithm === "password";
    $("iv-field").hidden = $("mode").value !== "CBC";
    $("key-size").textContent = algorithm === "aes" ? "16 / 24 / 32 字节" : algorithm === "des" ? "8 字节" : "16 / 24 字节";
    $("iv-size").textContent = algorithm === "aes" ? "16 字节" : "8 字节";
    $("parameter-summary").textContent = algorithms[algorithm] + (block ? ` · ${$("mode").value}` : "");
    const hints = [];
    if (["des", "tripledes"].includes(algorithm)) hints.push("DES / 3DES 仅用于已有系统兼容，新数据建议使用 AES 密码模式。");
    if (block && $("mode").value === "ECB") hints.push("ECB 会暴露重复数据特征。");
    if (block) hints.push("此模式不校验密文完整性；参数错误时也可能得到无意义的文本。");
    $("compatibility-hint").hidden = !hints.length;
    $("compatibility-hint").textContent = hints.join(" ");
    $("input-label").textContent = decrypt ? "密文输入" : "明文输入";
    $("output-label").textContent = decrypt ? "明文结果" : "密文结果";
    $("input").placeholder = decrypt
      ? algorithm === "password" ? "粘贴完整的 AES 密码模式 JSON 密文包" : `粘贴 ${$("output-format").value === "hex" ? "Hex" : "Base64"} 密文`
      : "输入需要加密的 UTF-8 文本，也支持中文和 Emoji";
    $("run").textContent = busy ? "处理中…" : decrypt ? "解密" : "加密";
    for (const button of document.querySelectorAll("[data-direction]")) {
      button.setAttribute("aria-pressed", String((button.dataset.direction === "decrypt") === decrypt));
    }
    $("copy-result").disabled = busy || !hasResult;
    $("reuse").disabled = busy || !hasResult;
    $("copy-public").disabled = busy || !$("public-key").value;
    $("copy-private").disabled = busy || !$("private-key").value;
    $("input-count").textContent = `${encoder.encode($("input").value).length.toLocaleString()} 字节`;
  }

  function setBusy(value) {
    busy = value;
    document.querySelector(".workspace").setAttribute("aria-busy", String(value));
    for (const control of document.querySelectorAll("#settings input, #settings textarea, #settings select, #settings button, #algorithm, #input, #output-format, [data-direction], #run")) {
      control.disabled = value;
    }
    $("generate-rsa").textContent = "生成密钥对";
    render();
  }

  function options() {
    return {
      algorithm: $("algorithm").value, decrypt, password: $("password").value,
      mode: $("mode").value, padding: $("padding").value,
      key: $("key").value, iv: $("iv").value, keyFormat,
      outputFormat: $("output-format").value,
      publicKey: $("public-key").value, privateKey: $("private-key").value
    };
  }

  async function run() {
    if (busy) return;
    invalidate();
    const token = revision;
    const selected = options();
    const text = $("input").value;
    setBusy(true);
    notice("正在本地处理…");
    try {
      const result = await C.convert(text, selected);
      if (token !== revision) return;
      $("output").value = result;
      hasResult = true;
      notice(`${selected.decrypt ? "解密" : "加密"}完成 · ${encoder.encode(result).length.toLocaleString()} 字节${result === "" ? "（空文本）" : ""}`);
    } catch (error) {
      if (token === revision) notice(error.message || "处理失败，请检查输入与参数。", true);
    } finally { if (token === revision) setBusy(false); }
  }

  async function copyText(value, label) {
    try {
      if (typeof api?.copyText === "function") {
        if (!await api.copyText(value)) throw new Error("宿主未能写入剪贴板");
      } else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else throw new Error("当前环境不支持自动复制，请选中文本手动复制");
      notice(`${label}已复制到剪贴板`);
    } catch (error) { notice(`复制失败：${error.message}`, true); }
  }

  function setKeyFormat(next) {
    try {
      const values = ["key", "iv"].map(id => {
        const value = $(id).value;
        if (!value) return "";
        const bytes = C.parseBytes(value, keyFormat, id === "key" ? "密钥" : "IV");
        if (next !== "utf8") return C.formatBytes(bytes, next);
        let decoded;
        try { decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
        catch { throw new Error("当前密钥或 IV 无法表示为 UTF-8 文本，请使用 Hex 或 Base64。"); }
        if (/[\r\n]/.test(decoded)) throw new Error("当前密钥或 IV 含换行字节，请使用 Hex 或 Base64。");
        return decoded;
      });
      [$("key").value, $("iv").value] = values;
      keyFormat = next;
      $("key-format").value = next;
      return true;
    } catch (error) {
      $("key-format").value = keyFormat;
      notice(error.message, true);
      return false;
    }
  }

  function generateSecret(ivOnly) {
    invalidate();
    try {
      if (ivOnly) {
        if (keyFormat === "utf8" && !setKeyFormat("hex")) return;
        const size = $("algorithm").value === "aes" ? 16 : 8;
        $("iv").value = C.formatBytes(C.randomBytes(size), keyFormat);
        notice("已生成随机 IV；本次加密后请与密文一起保留。");
      } else {
        const algorithm = $("algorithm").value;
        const keySize = algorithm === "aes" ? 32 : algorithm === "des" ? 8 : 24;
        const nextKey = C.formatBytes(C.randomBytes(keySize), "hex");
        const nextIv = C.formatBytes(C.randomBytes(algorithm === "aes" ? 16 : 8), "hex");
        keyFormat = "hex";
        $("key-format").value = "hex";
        $("key").value = nextKey;
        $("iv").value = nextIv;
        notice("已生成随机密钥和 IV（Hex），请自行保存。");
      }
    } catch (error) { notice(error.message, true); }
    render();
  }

  async function generateRsa() {
    if (busy) return;
    invalidate();
    const token = revision;
    setBusy(true);
    $("generate-rsa").textContent = "生成中…";
    notice("正在本地生成 RSA 密钥对…");
    try {
      const pair = await C.generateRsa(Number($("rsa-bits").value));
      if (token !== revision) return;
      $("public-key").value = pair.publicKey;
      $("private-key").value = pair.privateKey;
      notice("RSA 密钥对已生成，请复制保存；退出插件后会清空。");
    } catch (error) {
      if (token === revision) notice(error.message || "RSA 密钥生成失败。", true);
    } finally { if (token === revision) setBusy(false); }
  }

  function clearAll(showNotice = true) {
    invalidate();
    for (const id of ["input", "password", "key", "iv", "public-key", "private-key"]) $(id).value = "";
    for (const [field, button] of [["password", "toggle-password"], ["key", "toggle-key"]]) {
      $(field).type = "password";
      $(button).textContent = "显示";
      $(button).setAttribute("aria-pressed", "false");
    }
    setBusy(false);
    if (showNotice) notice("已清空输入、结果、密码和密钥。");
  }

  $("run").onclick = run;
  $("clear").onclick = () => clearAll();
  $("generate-rsa").onclick = generateRsa;
  $("generate-key").onclick = () => generateSecret(false);
  $("generate-iv").onclick = () => generateSecret(true);
  $("generate-password").onclick = () => {
    invalidate();
    try {
      $("password").value = C.formatBytes(C.randomBytes(24), "base64");
      notice("已生成随机密码，点击显示后可选中复制，请自行保存。");
    } catch (error) { notice(error.message, true); }
  };
  for (const [field, button] of [["password", "toggle-password"], ["key", "toggle-key"]]) {
    $(button).onclick = () => {
      const visible = $(field).type === "password";
      $(field).type = visible ? "text" : "password";
      $(button).textContent = visible ? "隐藏" : "显示";
      $(button).setAttribute("aria-pressed", String(visible));
    };
  }
  $("key-format").onchange = () => {
    invalidate();
    setKeyFormat($("key-format").value);
    render();
  };
  for (const id of ["input", "password", "key", "iv", "public-key", "private-key"]) {
    $(id).addEventListener("input", () => { invalidate(); render(); });
  }
  for (const id of ["algorithm", "mode", "padding", "output-format", "rsa-bits"]) {
    $(id).onchange = () => { invalidate(); render(); };
  }
  for (const button of document.querySelectorAll("[data-direction]")) {
    button.onclick = () => { decrypt = button.dataset.direction === "decrypt"; invalidate(); render(); };
  }
  $("copy-result").onclick = () => { if (hasResult) copyText($("output").value, "结果"); };
  $("copy-public").onclick = () => copyText($("public-key").value, "公钥");
  $("copy-private").onclick = () => copyText($("private-key").value, "私钥");
  $("reuse").onclick = () => {
    if (!hasResult || busy) return;
    const value = $("output").value;
    decrypt = !decrypt;
    invalidate();
    $("input").value = value;
    render();
    $("input").focus();
  };
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); run(); }
  });
  for (const type of ["dragover", "drop"]) {
    document.addEventListener(type, event => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); });
  }

  const themes = ["system", "light", "dark"];
  const themeNames = { system: "跟随系统", light: "浅色", dark: "深色" };
  try { const saved = localStorage.getItem("crypto-theme"); if (themes.includes(saved)) theme = saved; }
  catch { /* Theme persistence is optional. */ }
  function applyTheme() {
    document.documentElement.dataset.theme = theme;
    $("theme").textContent = `主题：${themeNames[theme]}`;
  }
  $("theme").onclick = () => {
    theme = themes[(themes.indexOf(theme) + 1) % themes.length];
    applyTheme();
    try { localStorage.setItem("crypto-theme", theme); } catch { /* Continue without persistence. */ }
  };

  api?.onPluginEnter?.(entry => {
    clearAll(false);
    const algorithm = Object.hasOwn(algorithms, entry?.code) ? entry.code : "password";
    $("algorithm").value = algorithm;
    let text = typeof entry?.payload === "string" ? entry.payload : "";
    const command = commands[algorithm].slice().sort((a, b) => b.length - a.length)
      .find(value => text.toLowerCase() === value.toLowerCase() || text.toLowerCase().startsWith(value.toLowerCase() + " "));
    if (command) text = text.slice(command.length).replace(/^ /, "");
    decrypt = Boolean(command?.includes("解密") && !command.includes("加解密"));
    $("input").value = text.slice(0, $("input").maxLength);
    $("settings").open = !window.matchMedia("(max-height: 400px)").matches;
    render();
    if (algorithm === "password") $("password").focus();
    else if (algorithm === "rsa") $(decrypt ? "private-key" : "public-key").focus();
    else $("key").focus();
  });
  api?.onPluginOut?.(() => clearAll(false));
  window.addEventListener("pagehide", () => clearAll(false));
  if (window.matchMedia("(max-height: 400px)").matches) $("settings").open = false;
  applyTheme();
  render();
})();
