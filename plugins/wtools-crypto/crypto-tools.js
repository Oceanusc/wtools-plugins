"use strict";

(() => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const MAX_BYTES = 512 * 1024;
  const ITERATIONS = 600000;

  function requireValue(condition, message) {
    if (!condition) throw new Error(message);
  }

  function subtle() {
    requireValue(Boolean(globalThis.crypto?.subtle), "当前环境不支持 Web Crypto，请在新版 WTools 中打开插件。");
    return globalThis.crypto.subtle;
  }

  function randomBytes(length) {
    requireValue(Boolean(globalThis.crypto?.getRandomValues), "当前环境不支持安全随机数，无法生成密钥。");
    return globalThis.crypto.getRandomValues(new Uint8Array(length));
  }

  function toBase64(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  }

  function fromBase64(text, label) {
    const value = text.replace(/\s/g, "");
    requireValue(value.length <= 1024 * 1024 && value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value), `${label}必须是标准 Base64（包含末尾补位）。`);
    const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
    requireValue(toBase64(bytes) === value, `${label}的 Base64 编码无效。`);
    return bytes;
  }

  function parseBytes(text, format, label) {
    if (format === "utf8") return encoder.encode(text);
    if (format === "base64") return fromBase64(text, label);
    requireValue(format === "hex", "不支持的字节格式。");
    const value = text.replace(/\s/g, "");
    requireValue(value.length % 2 === 0 && /^[0-9a-f]*$/i.test(value), `${label}必须是偶数位十六进制字符。`);
    return Uint8Array.from(value.match(/../g) ?? [], pair => parseInt(pair, 16));
  }

  function formatBytes(bytes, format) {
    requireValue(format === "hex" || format === "base64", "密文仅支持 Base64 或 Hex。");
    return format === "base64" ? toBase64(bytes) : Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function readText(text) {
    requireValue(text.length <= MAX_BYTES * 2, "输入文本不能超过 512 KiB（UTF-8）。");
    const bytes = encoder.encode(text);
    requireValue(bytes.length <= MAX_BYTES, "输入文本不能超过 512 KiB（UTF-8）。");
    return bytes;
  }

  function decodeText(bytes) {
    try { return decoder.decode(bytes); }
    catch { throw new Error("解密结果不是有效的 UTF-8 文本，请检查密钥、IV 和加密参数。"); }
  }

  async function passwordKey(password, salt, usage) {
    requireValue(password.length > 0, "请输入密码，空格也会作为密码的一部分。");
    requireValue(password.length <= 4096, "密码不能超过 4096 个字符。");
    const api = subtle();
    const material = await api.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
    return api.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, material,
      { name: "AES-GCM", length: 256 }, false, [usage]);
  }

  async function passwordCipher(text, password, decrypt) {
    if (!decrypt) {
      const data = readText(text);
      const salt = randomBytes(16), iv = randomBytes(12);
      const key = await passwordKey(password, salt, "encrypt");
      const encrypted = await subtle().encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, data);
      return JSON.stringify({ format: "wtools-crypto", version: 1, algorithm: "AES-256-GCM",
        kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: toBase64(salt), iv: toBase64(iv),
        ciphertext: toBase64(new Uint8Array(encrypted)) }, null, 2);
    }
    requireValue(text.length <= 1024 * 1024, "密文包不能超过 1 MiB。");
    let packet;
    try { packet = JSON.parse(text); }
    catch { throw new Error("请输入本插件 AES 密码模式生成的完整 JSON 密文包。"); }
    requireValue(packet && packet.format === "wtools-crypto" && packet.version === 1 &&
      packet.algorithm === "AES-256-GCM" && packet.kdf === "PBKDF2-SHA256" && packet.iterations === ITERATIONS,
    "密文包格式或版本不支持，请使用原始加密工具及对应模式解密。");
    requireValue([packet.salt, packet.iv, packet.ciphertext].every(value => typeof value === "string"), "密文包缺少 salt、iv 或 ciphertext。");
    const salt = fromBase64(packet.salt, "盐值"), iv = fromBase64(packet.iv, "IV");
    const encrypted = fromBase64(packet.ciphertext, "密文");
    requireValue(salt.length === 16 && iv.length === 12 && encrypted.length >= 16 && encrypted.length <= MAX_BYTES + 16,
      "密文包的盐值、IV 或密文长度无效。");
    const key = await passwordKey(password, salt, "decrypt");
    let plain;
    try { plain = await subtle().decrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, encrypted); }
    catch { throw new Error("解密失败：密码不正确或密文已被修改。"); }
    return decodeText(new Uint8Array(plain));
  }

  function toWords(bytes) {
    const words = [];
    for (let i = 0; i < bytes.length; i++) words[i >>> 2] = (words[i >>> 2] ?? 0) | (bytes[i] << (24 - (i % 4) * 8));
    return window.CryptoJS.lib.WordArray.create(words, bytes.length);
  }

  function fromWords(value) {
    return Uint8Array.from({ length: value.sigBytes }, (_, i) => (value.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 255);
  }

  function blockCipher(text, options) {
    const { algorithm, mode, padding, keyFormat, ivFormat = keyFormat, key: keyText, iv: ivText, outputFormat, decrypt } = options;
    const C = window.CryptoJS;
    requireValue(Boolean(C), "本地加密库未加载，请重新安装插件。");
    const sizes = { aes: [16, 24, 32], des: [8], tripledes: [16, 24] };
    requireValue(Object.hasOwn(sizes, algorithm), "不支持的加密算法。");
    requireValue(["CBC", "ECB"].includes(mode) && ["pkcs7", "none"].includes(padding), "不支持的分组模式或填充方式。");
    const formatNames = { hex: "Hex", base64: "Base64", utf8: "文本（UTF-8）" };
    const key = parseBytes(keyText, keyFormat, "密钥");
    requireValue(sizes[algorithm].includes(key.length), `密钥必须是 ${sizes[algorithm].join(" / ")} 字节，按 ${formatNames[keyFormat]} 解析后为 ${key.length} 字节。${keyFormat !== "utf8" ? "普通文本密钥请选择「文本（UTF-8）」。" : ""}`);
    const blockSize = algorithm === "aes" ? 16 : 8;
    const iv = mode === "CBC" ? parseBytes(ivText, ivFormat, "IV") : null;
    requireValue(!iv || iv.length === blockSize, `CBC 模式的 IV 必须是 ${blockSize} 字节，按 ${formatNames[ivFormat]} 解析后为 ${iv?.length} 字节。${ivFormat !== "utf8" ? "普通文本 IV 请选择「文本（UTF-8）」。" : ""}`);
    let data = decrypt ? parseBytes(text, outputFormat, "密文") : readText(text);
    requireValue(data.length <= MAX_BYTES + blockSize, "密文超出 512 KiB 文本处理范围。");
    if (decrypt || padding === "none") requireValue(data.length > 0 && data.length % blockSize === 0,
      `密文或无填充的明文必须为非空，且字节长度为 ${blockSize} 的整数倍。`);
    if (!decrypt && padding === "pkcs7") {
      const count = blockSize - (data.length % blockSize);
      const padded = new Uint8Array(data.length + count);
      padded.set(data); padded.fill(count, data.length); data = padded;
    }
    const config = { mode: C.mode[mode], padding: C.pad.NoPadding };
    if (iv) config.iv = toWords(iv);
    const cipher = { aes: C.AES, des: C.DES, tripledes: C.TripleDES }[algorithm];
    if (!decrypt) return formatBytes(fromWords(cipher.encrypt(toWords(data), toWords(key), config).ciphertext), outputFormat);
    const result = cipher.decrypt(C.lib.CipherParams.create({ ciphertext: toWords(data) }), toWords(key), config);
    let bytes = fromWords(result);
    if (padding === "pkcs7") {
      const count = bytes[bytes.length - 1];
      requireValue(count >= 1 && count <= blockSize && bytes.subarray(bytes.length - count).every(byte => byte === count),
        "解密失败：PKCS#7 填充无效，请检查密钥、IV、模式和填充方式。");
      bytes = bytes.subarray(0, bytes.length - count);
    }
    requireValue(bytes.length <= MAX_BYTES, "解密文本不能超过 512 KiB。");
    return decodeText(bytes);
  }

  function pemBytes(pem, type) {
    requireValue(pem.length <= 16384, "PEM 密钥内容过长。");
    const value = pem.trim();
    const header = `-----BEGIN ${type} KEY-----`, footer = `-----END ${type} KEY-----`;
    requireValue(value.startsWith(header) && value.endsWith(footer),
      `请输入 ${type === "PUBLIC" ? "SPKI 公钥（BEGIN PUBLIC KEY）" : "未加密的 PKCS#8 私钥（BEGIN PRIVATE KEY）"}，不支持 PKCS#1。`);
    return fromBase64(value.slice(header.length, -footer.length), "PEM 密钥");
  }

  function toPem(buffer, type) {
    const lines = toBase64(new Uint8Array(buffer)).match(/.{1,64}/g).join("\n");
    return `-----BEGIN ${type} KEY-----\n${lines}\n-----END ${type} KEY-----`;
  }

  async function generateRsa(bits) {
    requireValue([2048, 3072, 4096].includes(bits), "RSA 密钥长度必须是 2048、3072 或 4096 位。");
    const api = subtle();
    const keys = await api.generateKey({ name: "RSA-OAEP", modulusLength: bits,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
    const publicKey = await api.exportKey("spki", keys.publicKey);
    const privateKey = await api.exportKey("pkcs8", keys.privateKey);
    return { publicKey: toPem(publicKey, "PUBLIC"), privateKey: toPem(privateKey, "PRIVATE") };
  }

  async function rsaCipher(text, options) {
    const { decrypt, publicKey, privateKey, outputFormat } = options;
    const api = subtle();
    const der = pemBytes(decrypt ? privateKey : publicKey, decrypt ? "PRIVATE" : "PUBLIC");
    let key;
    try {
      key = await api.importKey(decrypt ? "pkcs8" : "spki", der, { name: "RSA-OAEP", hash: "SHA-256" }, false, [decrypt ? "decrypt" : "encrypt"]);
    } catch { throw new Error("无法导入 RSA 密钥，请检查 PEM 格式与密钥内容。"); }
    const bits = key.algorithm.modulusLength;
    requireValue([2048, 3072, 4096].includes(bits), "仅支持 2048、3072、4096 位 RSA 密钥。");
    const keyBytes = bits / 8;
    const data = decrypt ? parseBytes(text, outputFormat, "密文") : readText(text);
    requireValue(decrypt ? data.length === keyBytes : data.length <= keyBytes - 66,
      decrypt ? `此密钥的 RSA 密文必须为 ${keyBytes} 字节。` : `此密钥最多加密 ${keyBytes - 66} 字节 UTF-8 文本，长文本请使用 AES。`);
    let result;
    try { result = await api[decrypt ? "decrypt" : "encrypt"]({ name: "RSA-OAEP" }, key, data); }
    catch { throw new Error("RSA 处理失败，请检查公私钥是否配对，以及密文和 OAEP SHA-256 参数。"); }
    return decrypt ? decodeText(new Uint8Array(result)) : formatBytes(new Uint8Array(result), outputFormat);
  }

  async function convert(text, options) {
    requireValue(typeof text === "string" && text.length <= 1536 * 1024, "输入内容过长，最多处理 512 KiB 文本。");
    if (options.algorithm === "password") return passwordCipher(text, options.password, options.decrypt);
    if (options.algorithm === "rsa") return rsaCipher(text, options);
    return blockCipher(text, options);
  }

  window.CryptoTools = { convert, generateRsa, randomBytes, formatBytes, parseBytes };
})();
