(() => {
  "use strict";
  const MAX_BYTES = 5 * 1024 * 1024;
  const $ = (id) => document.getElementById(id);
  const input = $("fileInput"), drop = $("dropzone"), analyze = $("analyzeBtn");
  let sourceText = "", sourceName = "", parsed = null;

  const knownProps = ["position", "scale", "rotation", "opacity", "alpha", "anchor", "volume"];
  const attr = (node, names) => {
    for (const name of names) {
      const value = node.getAttribute(name);
      if (value !== null && value !== "") return value;
    }
    return null;
  };
  const num = (value, fallback = 0) => {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const safeText = (value) => String(value ?? "").replace(/[<>]/g, "");

  function parseXml(xml) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("XML tidak valid atau file terpotong.");
    const all = [...doc.getElementsByTagName("*")];
    const layerNodes = all.filter(n => /layer|track|clip/i.test(n.localName) && !/layers|tracks|clips/i.test(n.localName));
    const keyNodes = all.filter(n => /keyframe|kf$/i.test(n.localName));
    const effectNodes = all.filter(n => /effect|filter/i.test(n.localName) && !/effects|filters/i.test(n.localName));
    const layers = layerNodes.map((node, index) => {
      const name = attr(node, ["name", "title", "label"]) || node.localName + " " + (index + 1);
      const type = attr(node, ["type", "kind", "layerType"]) || node.localName;
      const duration = num(attr(node, ["duration", "length", "end"]), 0);
      const start = num(attr(node, ["start", "startTime", "in"]), 0);
      const children = [...node.getElementsByTagName("*")];
      const props = {};
      for (const child of children) {
        const propName = (attr(child, ["name", "property", "type"]) || child.localName).toLowerCase();
        if (knownProps.some(p => propName.includes(p))) {
          const value = attr(child, ["value", "val", "v"]);
          if (value !== null) props[propName] = value;
        }
      }
      return { id: attr(node, ["id", "uuid"]) || "layer-" + index, name, type, start, duration, props };
    });
    const propertyCounts = Object.fromEntries(knownProps.map(p => [p, all.filter(n => {
      const name = (attr(n, ["name", "property", "type"]) || n.localName).toLowerCase();
      return name === p || name.includes(p);
    }).length]));
    const effectNames = effectNodes.map((node, i) => attr(node, ["name", "type", "id"]) || node.localName + " " + (i + 1));
    const root = doc.documentElement;
    return {
      projectName: attr(root, ["name", "title"]) || sourceName.replace(/\.xml$/i, ""),
      width: num(attr(root, ["width", "w"]), 1080),
      height: num(attr(root, ["height", "h"]), 1920),
      fps: num(attr(root, ["fps", "frameRate"]), 30),
      layers, keyframes: keyNodes.length, effectNames, propertyCounts,
      elementCount: all.length
    };
  }

  function showError(message) { $("errorBox").textContent = message; $("errorBox").classList.remove("hidden"); }
  function clearError() { $("errorBox").classList.add("hidden"); $("errorBox").textContent = ""; }
  function loadFile(file) {
    clearError();
    if (!file) return;
    if (!/\.xml$/i.test(file.name) && file.type !== "text/xml" && file.type !== "application/xml") return showError("Pilih file XML Alight Motion.");
    if (file.size > MAX_BYTES) return showError("Ukuran file melewati batas 5 MB.");
    if (!file.size) return showError("File kosong.");
    const reader = new FileReader();
    reader.onload = () => {
      sourceText = String(reader.result || ""); sourceName = file.name; parsed = null;
      $("fileName").textContent = file.name;
      $("fileSize").textContent = (file.size / 1024).toFixed(1) + " KB";
      $("fileRow").classList.remove("hidden"); $("dropTitle").textContent = "File siap dianalisis";
      $("dropHint").textContent = "Pilih Analyze preset untuk membaca struktur XML";
      analyze.disabled = false; $("results").classList.add("hidden");
    };
    reader.onerror = () => showError("Gagal membaca file dari perangkat.");
    reader.readAsText(file);
  }
  input.addEventListener("change", () => loadFile(input.files[0]));
  $("removeFile").addEventListener("click", () => {
    input.value = ""; sourceText = ""; sourceName = ""; parsed = null; analyze.disabled = true;
    $("fileRow").classList.add("hidden"); $("dropTitle").textContent = "Drop XML file here";
    $("dropHint").textContent = "atau tap untuk pilih file dari perangkat"; $("results").classList.add("hidden"); clearError();
  });
  ["dragenter", "dragover"].forEach(type => drop.addEventListener(type, e => { e.preventDefault(); drop.classList.add("dragover"); }));
  ["dragleave", "drop"].forEach(type => drop.addEventListener(type, e => { e.preventDefault(); drop.classList.remove("dragover"); }));
  drop.addEventListener("drop", e => loadFile(e.dataTransfer.files[0]));

  analyze.addEventListener("click", () => {
    clearError();
    try {
      parsed = parseXml(sourceText);
      $("layerCount").textContent = parsed.layers.length;
      $("keyCount").textContent = parsed.keyframes;
      $("effectCount").textContent = parsed.effectNames.length;
      const structure = [
        ["Project", parsed.projectName], ["Canvas", parsed.width + " × " + parsed.height],
        ["Frame rate", parsed.fps + " fps"], ["XML elements", parsed.elementCount]
      ];
      $("structureList").innerHTML = structure.map(([k,v]) => '<div class="report-item"><span>' + safeText(k) + '</span><span>' + safeText(v) + '</span></div>').join("");
      const notes = [];
      notes.push(parsed.layers.length ? parsed.layers.length + " layer/track node terdeteksi. Nama dan properti dasar disertakan dalam hasil." : "Tidak ditemukan node layer dengan pola nama umum. Struktur XML mungkin memakai schema berbeda.");
      notes.push(parsed.keyframes ? parsed.keyframes + " node keyframe terdeteksi. Nilai dan easing belum dipetakan penuh karena format AM dapat berbeda antarversi." : "Tidak ada node keyframe yang dikenali.");
      notes.push(parsed.effectNames.length ? "Efek terdeteksi: " + parsed.effectNames.slice(0, 8).join(", ") + (parsed.effectNames.length > 8 ? "…" : "") + ". Efek ini dicatat, bukan direplikasi otomatis." : "Tidak ada efek yang dikenali.");
      notes.push("Output saat ini adalah draft JSON eksperimental, bukan paket CapCut Android terverifikasi. Import langsung dan template sharing memerlukan pengujian pada versi CapCut target.");
      $("notesList").innerHTML = notes.map(n => '<div class="note">' + safeText(n) + '</div>').join("");
      $("statusLabel").textContent = "ANALYZED";
      $("results").classList.remove("hidden");
      $("results").scrollIntoView({behavior:"smooth", block:"start"});
    } catch (error) { showError(error.message || "Gagal menganalisis XML."); }
  });

  function makeDraft(data) {
    const now = Date.now();
    const durationUs = Math.max(1, ...data.layers.map(l => Math.round((l.start + l.duration) * 1000000)));
    const tracks = data.layers.map((layer, i) => ({
      id: "p2t_track_" + i, type: "video", attribute: 0, flag: 0,
      segments: [{
        id: "p2t_segment_" + i, material_id: "", source_timerange: { start: 0, duration: Math.round(layer.duration * 1000000) },
        target_timerange: { start: Math.round(layer.start * 1000000), duration: Math.round(layer.duration * 1000000) },
        extra_material_refs: [], render_index: i, p2t_source: { name: layer.name, type: layer.type, properties: layer.props }
      }]
    }));
    return {
      draft_version: "0.1.0-experimental",
      disclaimer: "Unofficial experimental interchange JSON. Not verified as an importable CapCut Android draft.",
      id: "p2t_" + now, name: data.projectName,
      duration: durationUs, fps: data.fps,
      canvas_config: { width: data.width, height: data.height, ratio: data.width / data.height },
      tracks, materials: { videos: [], audios: [], texts: [], effects: [] },
      source: { application: "Alight Motion XML", file: sourceName, detected_keyframes: data.keyframes, detected_effects: data.effectNames },
      conversion: { mapped_properties: knownProps.filter(p => data.propertyCounts[p] > 0), unsupported_effects: data.effectNames, notes: "Layer metadata only. Media assets, exact easing, masks, transitions, and effect rendering are not yet converted." }
    };
  }
  $("exportBtn").addEventListener("click", () => {
    if (!parsed) return;
    const blob = new Blob([JSON.stringify(makeDraft(parsed), null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = sourceName.replace(/\.xml$/i, "") + ".capcut-experimental.json";
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  });
})();