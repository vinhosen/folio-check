/* FolioCheck 2.0 — Client-Side OCR Runner & Live Camera Barcode/QR Scanner */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  /* === Lazy Tesseract.js + tessdata_best Thai/English OCR === */
  var OCR_LOAD_PROMISE = null;
  var OCR_SESSION = 0;
  var OCR_ACTIVE_WORKER = null;
  var OCR_CUR_FILE = null;
  var OCR_FILE_NAME = "";
  var OCR_ROT = 0;
  var OCR_RUNNING = false;

  var OCR_STAGE_LABELS = {
    "loading tesseract core": "กำลังโหลดเอนจิน OCR…",
    "initializing tesseract": "กำลังเตรียมตัวอ่าน OCR…",
    "loading language traineddata":
      "กำลังดาวน์โหลดไฟล์ภาษา (ครั้งแรกอาจใช้เวลาสักครู่)…",
    "initializing api": "กำลังตั้งค่าระบบอ่านข้อความ…",
    "recognizing text": "กำลังอ่านข้อความจากภาพ…",
  };

  function loadTesseract() {
    if (typeof root.Tesseract !== "undefined") return Promise.resolve(root.Tesseract);
    if (OCR_LOAD_PROMISE) return OCR_LOAD_PROMISE;
    OCR_LOAD_PROMISE = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src =
        "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      sc.integrity =
        "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F";
      sc.crossOrigin = "anonymous";
      sc.async = true;
      sc.onload = function () {
        if (typeof root.Tesseract !== "undefined") resolve(root.Tesseract);
        else {
          OCR_LOAD_PROMISE = null;
          reject(new Error("โหลด Tesseract.js ไม่สำเร็จ"));
        }
      };
      sc.onerror = function () {
        OCR_LOAD_PROMISE = null;
        reject(new Error("โหลด Tesseract.js ไม่สำเร็จ (ตรวจอินเทอร์เน็ต)"));
      };
      document.head.appendChild(sc);
    });
    return OCR_LOAD_PROMISE;
  }

  async function createOcrWorker(TLib, lang, useBest, logger) {
    var oem = TLib.OEM && TLib.OEM.LSTM_ONLY != null ? TLib.OEM.LSTM_ONLY : 1;
    var w = null;
    if (useBest) {
      try {
        w = await TLib.createWorker(lang, oem, {
          langPath: "https://tessdata.projectnaptha.com/4.0.0_best",
          cachePath: "fc-best-v1",
          logger: logger,
        });
      } catch (e) {
        if (logger) {
          logger({
            status: "ใช้โมเดลมาตรฐานแทน (โหลดโมเดล Best ไม่สำเร็จ)…",
            progress: 0,
          });
        }
        w = null;
      }
    }
    if (!w) w = await TLib.createWorker(lang, oem, { logger: logger });
    if (w && typeof w.setParameters === "function") {
      try {
        await w.setParameters({
          preserve_interword_spaces: "1",
          user_defined_dpi: "300",
        });
      } catch (e) {}
    }
    return w;
  }

  function stopActiveOcr() {
    OCR_SESSION++;
    OCR_RUNNING = false;
    if (OCR_ACTIVE_WORKER) {
      var w = OCR_ACTIVE_WORKER;
      OCR_ACTIVE_WORKER = null;
      try {
        w.terminate();
      } catch (e) {}
    }
    FC.events.emit("ocr:stopped");
  }

  async function ocrPdfToText(file, opts) {
    opts = opts || {};
    var E = FC.engines;
    var L = root.pdfjsLib;
    if (!L) throw new Error("โหลดตัวอ่าน PDF ไม่สำเร็จ");
    L.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    var buf = await file.arrayBuffer();
    var pdf = await L.getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
    }).promise;
    var totalPages = pdf.numPages || 0;
    if (!totalPages) throw new Error("ไม่พบหน้าเอกสารในไฟล์ PDF นี้");
    var TLib = await loadTesseract();
    var lang = opts.lang || "tha+eng";
    var enhance = opts.enhance !== false;
    var useBest = opts.useBest !== false;
    var rot = (((opts.rot || 0) % 360) + 360) % 360;
    var sessionId = opts.sessionId;
    var onProgress = opts.onProgress || function () {};
    var onPreview = opts.onPreview || function () {};
    var worker = null;
    var curPageIdx = 0;
    var logger = function (m) {
      if (!m || (sessionId != null && sessionId !== OCR_SESSION)) return;
      if (m.status === "recognizing text" && typeof m.progress === "number") {
        var overall = ((curPageIdx + m.progress) / totalPages) * 100;
        onProgress(
          "กำลังสแกน PDF หน้า " + (curPageIdx + 1) + "/" + totalPages + "…",
          overall
        );
      } else if (m.status) {
        onProgress(
          OCR_STAGE_LABELS[m.status] || m.status,
          typeof m.progress === "number" ? m.progress * 100 : null
        );
      }
    };
    try {
      if (typeof TLib.createWorker === "function") {
        onProgress("กำลังเตรียมเอนจิน OCR สำหรับ PDF (" + totalPages + " หน้า)…", 0);
        worker = await createOcrWorker(TLib, lang, useBest, logger);
        if (sessionId != null) {
          if (sessionId !== OCR_SESSION) {
            try {
              await worker.terminate();
            } catch (e) {}
            return null;
          }
          OCR_ACTIVE_WORKER = worker;
        }
      }
      var pageTexts = [];
      for (var p = 1; p <= totalPages; p++) {
        if (sessionId != null && sessionId !== OCR_SESSION) return null;
        curPageIdx = p - 1;
        onProgress(
          "กำลังแปลงหน้า PDF " + p + "/" + totalPages + " เป็นภาพ…",
          ((p - 1) / totalPages) * 100
        );
        var page = await pdf.getPage(p);
        var vp1 = page.getViewport({ scale: 1, rotation: rot });
        var scale = Math.min(
          3,
          Math.max(1.5, 2000 / Math.max(1, vp1.width, vp1.height))
        );
        var vp = page.getViewport({ scale: scale, rotation: rot });
        var rawC = document.createElement("canvas");
        rawC.width = Math.max(1, Math.round(vp.width));
        rawC.height = Math.max(1, Math.round(vp.height));
        var rctx = rawC.getContext("2d", { willReadFrequently: true });
        rctx.fillStyle = "#FFFFFF";
        rctx.fillRect(0, 0, rawC.width, rawC.height);
        await page.render({ canvasContext: rctx, viewport: vp }).promise;
        if (page.cleanup) {
          try {
            page.cleanup();
          } catch (e) {}
        }
        if (sessionId != null && sessionId !== OCR_SESSION) {
          rawC.width = 0;
          rawC.height = 0;
          return null;
        }
        var procC = E.preprocessCanvasForOcr(rawC, enhance);
        rawC.width = 0;
        rawC.height = 0;
        if (p === 1) {
          onPreview(
            E.makePreviewThumb(procC),
            "PDF สแกน " + totalPages + " หน้า · หมุน " + rot + "°"
          );
        }
        onProgress(
          "กำลังสแกน PDF หน้า " + p + "/" + totalPages + "…",
          ((p - 0.5) / totalPages) * 100
        );
        var res = worker
          ? await worker.recognize(procC)
          : await TLib.recognize(procC, lang, { logger: logger });
        procC.width = 0;
        procC.height = 0;
        if (sessionId != null && sessionId !== OCR_SESSION) return null;
        var cleaned = E.cleanOcrText((res && res.data && res.data.text) || "");
        if (cleaned) {
          pageTexts.push(
            totalPages > 1 ? "--- หน้า " + p + " ---\n" + cleaned : cleaned
          );
        }
      }
      return { text: pageTexts.join("\n"), pages: totalPages };
    } finally {
      if (worker) {
        if (OCR_ACTIVE_WORKER === worker) OCR_ACTIVE_WORKER = null;
        try {
          await worker.terminate();
        } catch (e) {}
      }
      if (pdf && pdf.destroy) {
        try {
          pdf.destroy();
        } catch (e) {}
      }
    }
  }

  async function runOcr(file, opts) {
    if (!file) return null;
    opts = opts || {};
    var E = FC.engines;
    stopActiveOcr();
    var mySession = OCR_SESSION;
    OCR_RUNNING = true;
    OCR_CUR_FILE = file;
    if (!opts.keepRot) OCR_ROT = 0;
    OCR_FILE_NAME = file.name.replace(/\.[^.]+$/, "");
    var lang = opts.lang || "tha+eng";
    var enhance = opts.enhance !== false;
    var useBest = opts.useBest !== false;

    FC.events.emit("ocr:start", { fileName: file.name });
    FC.events.emit("ocr:progress", {
      status: "กำลังเตรียมภาพและเอนจิน OCR (ครั้งแรกอาจใช้เวลาสักครู่)…",
      pct: 0,
    });

    try {
      if (E.isPdfFile(file)) {
        var pdfOut = await ocrPdfToText(file, {
          lang: lang,
          enhance: enhance,
          useBest: useBest,
          rot: OCR_ROT,
          sessionId: mySession,
          onProgress: function (st, pct) {
            if (mySession === OCR_SESSION) {
              FC.events.emit("ocr:progress", { status: st, pct: pct });
            }
          },
          onPreview: function (url, meta) {
            if (mySession === OCR_SESSION) {
              FC.events.emit("ocr:preview", { url: url, meta: meta });
            }
          },
        });
        if (!pdfOut || mySession !== OCR_SESSION) return null;
        OCR_RUNNING = false;
        FC.events.emit("ocr:progress", {
          status: "อ่าน PDF สแกนครบ " + pdfOut.pages + " หน้าแล้ว",
          pct: 100,
        });
        FC.events.emit("ocr:done", { text: pdfOut.text, file: file });
        return pdfOut.text;
      }

      var prep = await E.prepareImageCanvasForOcr(file, OCR_ROT, enhance);
      if (mySession !== OCR_SESSION) {
        if (prep && prep.canvas) {
          prep.canvas.width = 0;
          prep.canvas.height = 0;
        }
        return null;
      }
      if (prep && prep.previewUrl) {
        FC.events.emit("ocr:preview", {
          url: prep.previewUrl,
          meta: (enhance ? "ปรับคมชัดแล้ว" : "ภาพต้นฉบับ") + " · หมุน " + OCR_ROT + "°",
        });
      } else {
        FC.events.emit("ocr:preview", { url: "", meta: "" });
      }

      var TLib = await loadTesseract();
      if (mySession !== OCR_SESSION) {
        if (prep && prep.canvas) {
          prep.canvas.width = 0;
          prep.canvas.height = 0;
        }
        return null;
      }

      var logger = function (m) {
        if (!m || mySession !== OCR_SESSION) return;
        FC.events.emit("ocr:progress", {
          status: m.status ? OCR_STAGE_LABELS[m.status] || m.status : null,
          pct: typeof m.progress === "number" ? m.progress * 100 : null,
        });
      };
      var inputSrc = prep && prep.canvas ? prep.canvas : file;
      var res = null;
      var worker = null;
      try {
        if (typeof TLib.createWorker === "function") {
          worker = await createOcrWorker(TLib, lang, useBest, logger);
          if (mySession !== OCR_SESSION) {
            try {
              await worker.terminate();
            } catch (e) {}
            return null;
          }
          OCR_ACTIVE_WORKER = worker;
          res = await worker.recognize(inputSrc);
        } else {
          res = await TLib.recognize(inputSrc, lang, { logger: logger });
        }
      } finally {
        if (prep && prep.canvas) {
          prep.canvas.width = 0;
          prep.canvas.height = 0;
        }
        if (worker) {
          if (OCR_ACTIVE_WORKER === worker) OCR_ACTIVE_WORKER = null;
          try {
            await worker.terminate();
          } catch (e) {}
        }
      }
      if (mySession !== OCR_SESSION) return null;
      var txt = E.cleanOcrText((res && res.data && res.data.text) || "");
      OCR_RUNNING = false;
      FC.events.emit("ocr:progress", { status: "อ่านข้อความเสร็จสิ้น", pct: 100 });
      FC.events.emit("ocr:done", { text: txt, file: file });
      return txt;
    } catch (e) {
      if (mySession !== OCR_SESSION) return null;
      OCR_RUNNING = false;
      FC.events.emit("ocr:error", {
        message: (e && e.message) || "ไม่สามารถอ่านข้อความจากไฟล์ได้",
      });
      return null;
    }
  }

  /* === Inline Camera Barcode/QR Scanner for Quick Operations === */
  var RR_CAM = {
    active: false,
    starting: false,
    session: 0,
    stream: null,
    timer: null,
    detector: null,
    errCount: 0,
    canvas: null,
    ctx: null,
    lastCode: "",
    lastAt: 0,
    isAllowed: function () {
      return true;
    },
    getVideoEl: function () {
      return document.getElementById("rr-cam-vid");
    },
    onScan: function () {},
  };
  var JSQR_PROMISE = null;

  function loadJsQr() {
    if (typeof root.jsQR === "function") return Promise.resolve(root.jsQR);
    if (JSQR_PROMISE) return JSQR_PROMISE;
    JSQR_PROMISE = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js";
      sc.integrity =
        "sha384-hStSInNIZ8ljtOVrmrgf7zdHMapaLBWoSnPTtF0nzsybp4+LuhDz6sHuEVpWIX8o";
      sc.crossOrigin = "anonymous";
      sc.async = true;
      sc.onload = function () {
        if (typeof root.jsQR === "function") resolve(root.jsQR);
        else {
          JSQR_PROMISE = null;
          reject(new Error("โหลดตัวอ่าน QR ไม่สำเร็จ"));
        }
      };
      sc.onerror = function () {
        JSQR_PROMISE = null;
        reject(new Error("โหลดตัวอ่าน QR ไม่สำเร็จ (ตรวจอินเทอร์เน็ต)"));
      };
      document.head.appendChild(sc);
    });
    return JSQR_PROMISE;
  }

  function stopRrCam() {
    RR_CAM.session++;
    RR_CAM.active = false;
    RR_CAM.starting = false;
    RR_CAM.errCount = 0;
    if (RR_CAM.timer) {
      clearTimeout(RR_CAM.timer);
      RR_CAM.timer = null;
    }
    if (RR_CAM.stream) {
      try {
        RR_CAM.stream.getTracks().forEach(function (t) {
          t.stop();
        });
      } catch (e) {}
      RR_CAM.stream = null;
    }
    var vid = RR_CAM.getVideoEl ? RR_CAM.getVideoEl() : null;
    if (vid) {
      try {
        vid.pause();
        vid.srcObject = null;
      } catch (e) {}
    }
    FC.events.emit("rr:cam-box", { open: false });
  }

  function onRrScanned(rawCode) {
    var code = String(rawCode || "").trim();
    if (!code) return;
    var now = Date.now();
    if (code === RR_CAM.lastCode && now - RR_CAM.lastAt < 1500) return;
    RR_CAM.lastCode = code;
    RR_CAM.lastAt = now;
    FC.events.emit("rr:cam-hit", { code: code });
    if (RR_CAM.onScan) RR_CAM.onScan(code);
  }

  async function rrCamTick(sessionId) {
    if (!RR_CAM.active || sessionId !== RR_CAM.session || !RR_CAM.isAllowed())
      return;
    var vid = RR_CAM.getVideoEl ? RR_CAM.getVideoEl() : null;
    try {
      if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        if (RR_CAM.detector) {
          var codes = await RR_CAM.detector.detect(vid);
          if (!RR_CAM.active || sessionId !== RR_CAM.session) return;
          RR_CAM.errCount = 0;
          if (codes && codes.length && codes[0].rawValue)
            onRrScanned(codes[0].rawValue);
        } else if (typeof root.jsQR === "function") {
          if (!RR_CAM.canvas) {
            RR_CAM.canvas = document.createElement("canvas");
            RR_CAM.ctx = RR_CAM.canvas.getContext("2d", {
              willReadFrequently: true,
            });
          }
          var w = Math.min(640, vid.videoWidth);
          var h = Math.round(vid.videoHeight * (w / vid.videoWidth));
          if (RR_CAM.canvas.width !== w || RR_CAM.canvas.height !== h) {
            RR_CAM.canvas.width = w;
            RR_CAM.canvas.height = h;
          }
          RR_CAM.ctx.drawImage(vid, 0, 0, w, h);
          var img = RR_CAM.ctx.getImageData(0, 0, w, h);
          var qr = root.jsQR(img.data, w, h, { inversionAttempts: "dontInvert" });
          RR_CAM.errCount = 0;
          if (qr && qr.data) onRrScanned(qr.data);
        }
      }
    } catch (e) {
      RR_CAM.errCount++;
      if (RR_CAM.errCount >= 5 && RR_CAM.detector) {
        RR_CAM.detector = null;
        RR_CAM.errCount = 0;
        FC.events.emit("rr:cam-msg", {
          msg: "ตัวสแกนเบราว์เซอร์ขัดข้อง — กำลังสลับเป็นตัวอ่าน QR สำรอง…",
        });
        try {
          await loadJsQr();
          if (!RR_CAM.active || sessionId !== RR_CAM.session) return;
          FC.events.emit("rr:cam-msg", {
            msg: "กำลังสแกน QR Code (โหมดสำรอง)…",
          });
        } catch (e2) {
          if (RR_CAM.active && sessionId === RR_CAM.session) {
            stopRrCam();
            FC.events.emit("rr:cam-error", {
              msg:
                "ไม่สามารถสแกนด้วยกล้องได้: " +
                (e2 && e2.message ? e2.message : "ตรวจอินเทอร์เน็ต"),
            });
          }
          return;
        }
      } else if (RR_CAM.errCount >= 10 && !RR_CAM.detector) {
        stopRrCam();
        FC.events.emit("rr:cam-error", {
          msg: "ไม่สามารถอ่านภาพจากกล้องได้ กรุณาลองใหม่อีกครั้ง",
        });
        return;
      }
    }
    if (RR_CAM.active && sessionId === RR_CAM.session) {
      RR_CAM.timer = setTimeout(function () {
        rrCamTick(sessionId);
      }, 180);
    }
  }

  async function startRrCam(opts) {
    opts = opts || {};
    if (opts.isAllowed) RR_CAM.isAllowed = opts.isAllowed;
    if (opts.getVideoEl) RR_CAM.getVideoEl = opts.getVideoEl;
    if (opts.onScan) RR_CAM.onScan = opts.onScan;

    if (RR_CAM.active) {
      stopRrCam();
      return;
    }
    if (RR_CAM.starting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      FC.events.emit("rr:cam-error", {
        msg: "เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง (ต้องใช้งานผ่าน HTTPS)",
      });
      return;
    }
    var mySession = ++RR_CAM.session;
    RR_CAM.starting = true;
    RR_CAM.errCount = 0;
    FC.events.emit("rr:cam-box", { open: true });
    FC.events.emit("rr:cam-msg", { msg: "กำลังเปิดกล้อง…" });

    try {
      var wantFmts = [
        "qr_code",
        "code_128",
        "code_39",
        "ean_13",
        "ean_8",
        "upc_a",
        "upc_e",
        "codabar",
        "itf",
        "data_matrix",
      ];
      RR_CAM.detector = null;
      if (typeof root.BarcodeDetector === "function") {
        try {
          var sup =
            typeof root.BarcodeDetector.getSupportedFormats === "function"
              ? await root.BarcodeDetector.getSupportedFormats()
              : wantFmts;
          if (mySession !== RR_CAM.session || !RR_CAM.isAllowed()) return;
          if (Array.isArray(sup) && sup.indexOf("qr_code") > -1) {
            var useFmts = wantFmts.filter(function (f) {
              return sup.indexOf(f) > -1;
            });
            RR_CAM.detector = new root.BarcodeDetector(
              useFmts.length ? { formats: useFmts } : undefined
            );
          }
        } catch (e) {
          RR_CAM.detector = null;
        }
      }
      if (!RR_CAM.detector) {
        FC.events.emit("rr:cam-msg", { msg: "กำลังโหลดตัวอ่าน QR…" });
        await loadJsQr();
        if (mySession !== RR_CAM.session || !RR_CAM.isAllowed()) return;
      }
      var stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (mySession !== RR_CAM.session || !RR_CAM.isAllowed()) {
        try {
          stream.getTracks().forEach(function (t) {
            t.stop();
          });
        } catch (e) {}
        return;
      }
      RR_CAM.stream = stream;
      RR_CAM.active = true;
      RR_CAM.starting = false;
      var vid = RR_CAM.getVideoEl ? RR_CAM.getVideoEl() : null;
      if (vid) {
        vid.srcObject = stream;
        if (vid.play) {
          try {
            var pr = vid.play();
            if (pr && pr.catch) pr.catch(function () {});
          } catch (e) {}
        }
      }
      FC.events.emit("rr:cam-msg", {
        msg: RR_CAM.detector
          ? "กำลังสแกน QR / บาร์โค้ด…"
          : "กำลังสแกน QR Code…",
      });
      rrCamTick(mySession);
    } catch (e) {
      if (mySession === RR_CAM.session) {
        stopRrCam();
        FC.events.emit("rr:cam-error", {
          msg:
            "เปิดกล้องไม่สำเร็จ: " +
            (e && e.message ? e.message : "กรุณาอนุญาตสิทธิ์กล้อง"),
        });
      }
    } finally {
      if (mySession === RR_CAM.session) RR_CAM.starting = false;
    }
  }

  FC.media = {
    OCR_STAGE_LABELS: OCR_STAGE_LABELS,
    getOcrState: function () {
      return {
        file: OCR_CUR_FILE,
        fileName: OCR_FILE_NAME,
        rot: OCR_ROT,
        running: OCR_RUNNING,
      };
    },
    rotateOcr: function () {
      OCR_ROT = (OCR_ROT + 90) % 360;
      return OCR_ROT;
    },
    loadTesseract: loadTesseract,
    createOcrWorker: createOcrWorker,
    stopActiveOcr: stopActiveOcr,
    ocrPdfToText: ocrPdfToText,
    runOcr: runOcr,
    loadJsQr: loadJsQr,
    startRrCam: startRrCam,
    stopRrCam: stopRrCam,
    isCamActive: function () {
      return RR_CAM.active;
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
