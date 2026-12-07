
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* FIREBASE CONFIGURATION */

const firebaseConfig = {
  apiKey: "AIzaSyDAhf8-D9Iuu290MCDNA2ZsZ-Cr5ZQ4fgo",
  authDomain: "arunvskartikneet.firebaseapp.com",
  projectId: "arunvskartikneet",
  storageBucket: "arunvskartikneet.firebasestorage.app",
  messagingSenderId: "959137501629",
  appId: "1:959137501629:web:152e10ac989a279ebbc2d4"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);

/* APPLICATION STATE */

let user = null;
let test = null;
let questions = [];
let answers = {};
let marked = new Set();

let idx = 0;
let end = 0;
let tick = null;
let submitting = false;

let importedQuestions = [];
let importedPages = {};

/* MARK FOR REVIEW BUTTON */

const markReviewBtn = document.createElement("button");

markReviewBtn.id = "markReviewBtn";
markReviewBtn.className = "secondary";
markReviewBtn.textContent = "Mark for Review";

$("nextBtn").before(markReviewBtn);

/* GENERAL FUNCTIONS */

function show(id) {
  ["loginView", "appView", "examView", "resultView"].forEach(x => {
    $(x).classList.toggle("hide", x !== id);
  });
}

function say(id, message) {
  $(id).textContent = message;
}

function date(value) {
  return value?.toDate ? value.toDate() : new Date(value);
}

function err(e) {
  return e.code === "permission-denied"
    ? "Permission denied. Check Firestore rules."
    : e.message || "Unexpected error.";
}

function dataUrlSize(s) {
  return Math.ceil(s.length * 3 / 4);
}


function canvasJpeg(canvas, maxWidth = 1300, quality = 0.68) {
  let scale = Math.min(1, maxWidth / canvas.width);
  let result = "";

  for (let attempt = 0; attempt < 12; attempt++) {
    const c = document.createElement("canvas");

    c.width = Math.max(1, Math.round(canvas.width * scale));
    c.height = Math.max(1, Math.round(canvas.height * scale));

    const ctx = c.getContext("2d", { alpha: false });

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(canvas, 0, 0, c.width, c.height);

    result = c.toDataURL("image/jpeg", quality);

    if (dataUrlSize(result) <= 850000) {
      return result;
    }

    scale *= 0.85;
    quality = Math.max(0.35, quality - 0.025);
  }

  throw Error("PDF page image is too large. Try a lower-resolution PDF.");
}

$("loginForm").onsubmit = async e => {
  e.preventDefault();

  say("loginMessage", "Signing in...");

  try {
    await signInWithEmailAndPassword(
      auth,
      $("email").value.trim(),
      $("password").value
    );
  } catch (e) {
    say("loginMessage", err(e));
  }
};

$("logoutBtn").onclick = () => signOut(auth);

$("refreshBtn").onclick = dashboard;

/* DASHBOARD */

async function dashboard() {
  try {
    const snap = await getDocs(collection(db, "tests"));

    $("testList").innerHTML = "";

    if (!snap.size) {
      say("testList", "No tests yet.");
    }

    snap.docs.forEach(d => {
      const t = { id: d.id, ...d.data() };

      const el = document.createElement("div");
      const info = document.createElement("div");
      const h = document.createElement("b");
      const p = document.createElement("p");
      const b = document.createElement("button");

      el.className = "test";

      h.textContent = t.title;

      p.textContent =
        `${t.questionCount} questions · ` +
        `${t.durationMinutes} min · ` +
        `${date(t.startAt).toLocaleString()}`;

      b.className = "primary";

      b.textContent =
        Date.now() < date(t.startAt).getTime()
          ? "Not started"
          : "Take test";

      b.disabled = Date.now() < date(t.startAt).getTime();

      b.onclick = () => begin(t.id);

      info.append(h, p);
      el.append(info, b);

      $("testList").append(el);
    });

    await results();

  } catch (e) {
    say("testList", err(e));
  }
}

/* PDF AND ANSWER KEY IMPORT */

$("processFilesBtn").onclick = async () => {
  const pdfFile = $("paperPdf").files[0];
  const keyFile = $("answerPhoto").files[0];

  if (!pdfFile || !keyFile) {
    say("importMessage", "Choose both the PDF and answer-key photo.");
    return;
  }

  if (pdfFile.type !== "application/pdf") {
    say("importMessage", "Question paper must be a PDF.");
    return;
  }

  if (!window.pdfjsLib || !window.Tesseract) {
    say("importMessage", "PDF/OCR libraries did not load. Refresh the page.");
    return;
  }

  $("processFilesBtn").disabled = true;
  $("reviewArea").classList.add("hide");

  importedQuestions = [];
  importedPages = {};

  let worker;

  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    say("importMessage", "Reading answer key...");

    const keyText = await Tesseract.recognize(keyFile, "eng");

    const answerMap = parseAnswerKey(keyText.data.text);

    say("importMessage", "Opening PDF...");

    const pdf = await pdfjsLib.getDocument({
      data: await pdfFile.arrayBuffer()
    }).promise;

    worker = await Tesseract.createWorker("eng");

   
for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
  say(
    "importMessage",
    `Reading full PDF page ${pageNo} of ${pdf.numPages}...`
  );

  const page = await pdf.getPage(pageNo);

  // Render the complete original page.
  const viewport = page.getViewport({ scale: 1.6 });

  const canvas = document.createElement("canvas");

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const context = canvas.getContext("2d", { alpha: false });

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: context,
    viewport
  }).promise;

  // Save the full page, including diagrams and graphs.
  const pageImage = canvasJpeg(canvas);

  // OCR reads the complete page instead of half a page.
  const ocr = await worker.recognize(canvas);

  const found = parseQuestionsFromPage(
    ocr.data.text,
    pageNo,
    pageImage,
    answerMap
  );

  found.forEach(q => importedQuestions.push(q));

  if (found.length) {
    importedPages[String(pageNo)] = pageImage;
  }
}

      say(
        "importMessage",
        `Reading page ${pageNo} of ${pdf.numPages}...`
      );

      const page = await pdf.getPage(pageNo);

      const viewport = page.getViewport({ scale: 1.6 });

      const canvas = document.createElement("canvas");

      canvas.width = viewport.width;
      canvas.height = viewport.height;

      await page.render({
        canvasContext: canvas.getContext("2d"),
        viewport
      }).promise;

      const crop = document.createElement("canvas");

      crop.width = Math.floor(canvas.width * 0.51);
      crop.height = canvas.height;

      crop.getContext("2d").drawImage(
        canvas,
        0, 0, crop.width, canvas.height,
        0, 0, crop.width, canvas.height
      );

      const pageImage = canvasJpeg(crop, 850, 0.42);

      const ocr = await worker.recognize(crop);

      const found = parseQuestionsFromPage(
        ocr.data.text,
        pageNo,
        pageImage,
        answerMap
      );

      found.forEach(q => importedQuestions.push(q));

      if (found.length) {
        importedPages[String(pageNo)] = pageImage;
      }
    }

    await worker.terminate();
    worker = null;

    importedQuestions.sort((a, b) => a.number - b.number);

    importedQuestions = importedQuestions.filter(
      (q, i, a) => a.findIndex(x => x.number === q.number) === i
    );

    if (!importedQuestions.length) {
      throw Error("OCR could not identify numbered questions.");
    }

    renderReview();

    $("reviewArea").classList.remove("hide");

    say(
      "importMessage",
      `Found ${importedQuestions.length} question drafts. Check every question and answer.`
    );

  } catch (e) {
    say("importMessage", "Import failed: " + err(e));

  } finally {
    if (worker) await worker.terminate();

    $("processFilesBtn").disabled = false;
  }
};

/* ANSWER KEY READER */

function parseAnswerKey(text) {
  const map = {};

  const lines = text
    .split(/\n/)
    .map(x => x.trim())
    .filter(Boolean);

  for (const line of lines) {
    const re = /\b(\d{1,3})\s*[\.:)]?\s+(N\s*\/?\s*A|[1-4])\b/gi;

    let m;

    while ((m = re.exec(line)) !== null) {
      const n = Number(m[1]);

      if (n >= 1 && n <= 180) {
        map[n] = /^N/i.test(m[2])
          ? "NA"
          : Number(m[2]) - 1;
      }
    }
  }

  return map;
}

/* QUESTION READER */

function parseQuestionsFromPage(text, pageNo, pageImage, answerMap) {
  const lines = text
    .split(/\n/)
    .map(x => x.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const starts = [];

  lines.forEach((line, i) => {
    const m = line.match(/^(\d{1,3})[\.\)]\s+(.+)/);

    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 180) {
      starts.push({
        i,
        n: Number(m[1])
      });
    }
  });

  const out = [];

  for (let k = 0; k < starts.length; k++) {
    const start = starts[k];

    const endLine = starts[k + 1]?.i ?? lines.length;

    const block = lines.slice(start.i, endLine).join(" ");

    const body = block.replace(/^\d{1,3}[\.\)]\s*/, "");

    const optRe =
      /\(?([1-4])\)?\s+(.+?)(?=\s+\(?[1-4]\)?\s+|$)/g;

    const opts = [];

    let m;

    while ((m = optRe.exec(body)) !== null) {
      opts[Number(m[1]) - 1] = m[2].trim();
    }

    out.push({
      number: start.n,

      subject:
        start.n <= 45
          ? "Physics"
          : start.n <= 90
            ? "Chemistry"
            : "Biology",

      text: body.slice(0, 1200),

      options: [0, 1, 2, 3].map(i => opts[i] || ""),

      answer: Object.prototype.hasOwnProperty.call(answerMap, start.n)
        ? answerMap[start.n]
        : null,

      pageNo,
      pageImage
    });
  }

  return out;
}

/* MANUAL QUESTION REVIEW */

function renderReview() {
  $("reviewSummary").textContent =
    `${importedQuestions.length} questions detected. OCR may contain errors.`;

  const list = $("reviewList");

  list.innerHTML = "";

  importedQuestions.slice(0, 180).forEach((q, i) => {
    const card = document.createElement("article");

    card.className = "review-card";

    const title = document.createElement("b");

    title.textContent =
      `Q${q.number} · ${q.subject} · PDF page ${q.pageNo}`;

    const ta = document.createElement("textarea");

    ta.rows = 4;
    ta.value = q.text;
    ta.dataset.q = i;

    card.append(title, ta);

    ["Option A", "Option B", "Option C", "Option D"].forEach((name, j) => {
      const label = document.createElement("p");

      label.textContent = name;

      const input = document.createElement("input");

      input.type = "text";
      input.value = q.options[j] || "";
      input.dataset.option = i;
      input.dataset.index = j;
      input.placeholder = `Enter ${name}`;

      card.append(label, input);
    });

    const ans = document.createElement("select");

    ans.dataset.answer = i;

    [
      ["", "Unverified (no grace)"],
      ["NA", "Official N/A (grace +4)"],
      ["0", "Option A"],
      ["1", "Option B"],
      ["2", "Option C"],
      ["3", "Option D"]
    ].forEach(([value, label]) => {
      const o = document.createElement("option");

      o.value = value;
      o.textContent = label;

      ans.append(o);
    });

    if (q.answer !== null) {
      ans.value = String(q.answer);
    }

    card.append(
      document.createTextNode("Answer key: "),
      ans
    );

    const img = document.createElement("img");

    img.src = q.pageImage;
    img.className = "review-image";
    img.alt = `Original PDF page ${q.pageNo}`;

    card.append(img);

    list.append(card);
  });
}

/* CREATE TEST */

$("createTestBtn").onclick = async () => {
  $("createTestBtn").disabled = true;

  try {
    const title = $("testTitle").value.trim();

    const startAt = new Date($("startAt").value);

    const durationMinutes = Number($("duration").value);

    const reviewed = importedQuestions.slice(0, 180).map((q, i) => {
      const text = $("reviewList")
        .querySelector(`textarea[data-q="${i}"]`)
        .value.trim();

      const options = [0, 1, 2, 3].map(j =>
        $("reviewList")
          .querySelector(
            `input[data-option="${i}"][data-index="${j}"]`
          )
          .value.trim()
      );

      const answerValue = $("reviewList")
        .querySelector(`select[data-answer="${i}"]`)
        .value;

      if (!text) {
        throw Error(`Question ${q.number} needs text.`);
      }

      if (options.some(x => !x)) {
        throw Error(`Fill all four options for question ${q.number}.`);
      }

      return {
        number: q.number,
        subject: q.subject,
        text,
        options,

        answer:
          answerValue === ""
            ? null
            : answerValue === "NA"
              ? "NA"
              : Number(answerValue),

        pageNo: q.pageNo
      };
    });

    if (
      !title ||
      !Number.isFinite(startAt.getTime()) ||
      !Number.isFinite(durationMinutes) ||
      durationMinutes < 1
    ) {
      throw Error("Enter test title, start time and valid duration.");
    }

    for (const [pageNo, imageData] of Object.entries(importedPages)) {
      if (dataUrlSize(imageData) > 850000) {
        throw Error(`Page ${pageNo} image is too large for Firestore.`);
      }
    }

    const ref = await addDoc(collection(db, "tests"), {
      title,
      startAt,
      durationMinutes,
      questionCount: reviewed.length,
      createdBy: user.uid,
      createdAt: serverTimestamp()
    });

    for (const [pageNo, imageData] of Object.entries(importedPages)) {
      await setDoc(
        doc(db, "tests", ref.id, "pages", pageNo),
        { imageData }
      );
    }

    await setDoc(
      doc(db, "tests", ref.id, "content", "questions"),
      {
        items: reviewed.map(({ answer, ...q }) => q)
      }
    );

    await setDoc(doc(db, "answerKeys", ref.id), {
      answers: reviewed.map(q => q.answer)
    });

    say(
      "createMessage",
      `Created ${title} with ${reviewed.length} questions.`
    );

    await dashboard();

  } catch (e) {
    say("createMessage", err(e));

  } finally {
    $("createTestBtn").disabled = false;
  }
};

/* START EXAM */

async function begin(id) {
  try {
    const s = await getDoc(doc(db, "tests", id));

    if (!s.exists()) {
      throw Error("Test not found.");
    }

    test = {
      id,
      ...s.data()
    };

    const q = await getDoc(
      doc(db, "tests", id, "content", "questions")
    );

    questions = q.data()?.items || [];

    if (!questions.length) {
      throw Error("No questions in this test.");
    }

    if (Date.now() < date(test.startAt).getTime()) {
      throw Error("Exam has not started.");
    }

    const old = await getDoc(
      doc(db, "tests", id, "attempts", user.uid)
    );

    if (old.exists()) {
      throw Error("You already submitted this test.");
    }

    answers = {};
    marked = new Set();

    idx = 0;

    submitting = false;

    end = Date.now() + test.durationMinutes * 60000;

    $("examTitle").textContent = test.title;

    show("examView");

    await render();

    timer();

  } catch (e) {
    alert(err(e));
  }
}

/* EXAM SCREEN */

async function render() {
  const renderIndex = idx;

  const q = questions[renderIndex];

  if (!q) return;

  $("questionSubject").textContent = q.subject;

  $("questionCount").textContent =
    `Question ${renderIndex + 1} of ${questions.length}`;

  $("questionText").textContent = q.text;

  $("options").innerHTML = "";

  q.options.forEach((v, i) => {
    const l = document.createElement("label");

    l.className =
      "option" + (answers[renderIndex] === i ? " selected" : "");

    const r = document.createElement("input");

    r.type = "radio";
    r.name = "answer";
    r.checked = answers[renderIndex] === i;

    r.onchange = () => {
      answers[renderIndex] = i;
      render();
    };

    l.append(
      r,
      document.createTextNode(String.fromCharCode(65 + i) + ". " + v)
    );

    $("options").append(l);
  });

  const img = $("questionPageImage");

  img.classList.add("hide");
  img.removeAttribute("src");

  if (q.pageNo) {
    try {
      const p = await getDoc(
        doc(db, "tests", test.id, "pages", String(q.pageNo))
      );

      if (idx !== renderIndex) return;

      if (p.exists()) {
        img.src = p.data().imageData;
        img.classList.remove("hide");
      }

    } catch (e) {
      console.warn("Could not load page image", e);
    }
  }

  if (idx !== renderIndex) return;

  $("prevBtn").disabled = renderIndex === 0;

  $("nextBtn").textContent =
    renderIndex === questions.length - 1
      ? "Finish Questions"
      : "Save & Next";

  markReviewBtn.textContent =
    marked.has(renderIndex)
      ? "Remove Review Mark"
      : "Mark for Review";

  /* QUESTION PALETTE */

  $("palette").innerHTML = "";

  questions.forEach((_, i) => {
    const b = document.createElement("button");

    b.textContent = i + 1;

    if (answers[i] !== undefined) {
      b.classList.add("answered");
    }

    if (marked.has(i)) {
      b.classList.add("review");
    }

    if (i === renderIndex) {
      b.classList.add("current");
    }

    b.setAttribute("aria-label", `Go to question ${i + 1}`);

    b.onclick = () => {
      idx = i;
      render();
    };

    $("palette").append(b);
  });
}

/* MARK FOR REVIEW */

markReviewBtn.onclick = () => {
  if (marked.has(idx)) {
    marked.delete(idx);
  } else {
    marked.add(idx);
  }

  render();
};

/* QUESTION NAVIGATION */

$("prevBtn").onclick = () => {
  if (idx > 0) {
    idx--;
    render();
  }
};

$("nextBtn").onclick = () => {
  if (idx < questions.length - 1) {
    idx++;
    render();
  } else {
    if (
      confirm("You have reached the last question. Submit your test?")
    ) {
      submit(false);
    }
  }
};

/* TIMER */

function timer() {
  clearInterval(tick);

  const run = () => {
    const left = Math.max(0, end - Date.now());

    const minutes = Math.floor(left / 60000);
    const seconds = Math.floor((left % 60000) / 1000);

    $("timer").textContent =
      `${String(minutes).padStart(2, "0")}:` +
      `${String(seconds).padStart(2, "0")}`;

    if (!left) {
      clearInterval(tick);
      submit(true);
    }
  };

  run();

  tick = setInterval(run, 1000);
}

/* SUBMIT BUTTON */

$("submitBtn").onclick = () => {
  if (
    confirm("Submit now? You cannot change answers after submission.")
  ) {
    submit(false);
  }
};

/* SCORING AND RESULT SAVING */

async function submit(auto) {
  if (submitting) return;

  submitting = true;

  clearInterval(tick);

  $("submitBtn").disabled = true;

  try {
    const k = await getDoc(
      doc(db, "answerKeys", test.id)
    );

    if (!k.exists()) {
      throw Error("Answer key not found.");
    }

    const keys = k.data().answers;

    if (!Array.isArray(keys) || keys.length !== questions.length) {
      throw Error("Answer key does not match the questions.");
    }

    let correct = 0;
    let incorrect = 0;
    let attempted = 0;
    let unanswered = 0;
    let graceQuestions = 0;
    let unverifiedQuestions = 0;

    questions.forEach((q, i) => {
      const key = keys[i];

      if (key === "NA") {
        graceQuestions++;

      } else if (key === null || key === undefined) {
        unverifiedQuestions++;

      } else if (answers[i] !== undefined) {
        attempted++;

        if (answers[i] === key) {
          correct++;
        } else {
          incorrect++;
        }

      } else {
        unanswered++;
      }
    });

    const graceMarks = graceQuestions * 4;

    const score =
      correct * 4 - incorrect + graceMarks;

    await setDoc(
      doc(db, "tests", test.id, "attempts", user.uid),
      {
        answers,
        markedQuestions: Array.from(marked),

        score,
        correct,
        incorrect,
        attempted,
        unanswered,

        graceQuestions,
        graceMarks,
        unverifiedQuestions,

        email: user.email,
        uid: user.uid,

        submittedAt: serverTimestamp()
      }
    );

    say(
      "resultSummary",
      `${correct} correct · ${incorrect} incorrect · ` +
      `${unanswered} unanswered · ${graceQuestions} N/A · ` +
      `${unverifiedQuestions} unverified · ` +
      `${graceMarks} grace marks · Total: ${score}`
    );

    show("resultView");

  } catch (e) {
    alert("Submission failed: " + err(e));

    submitting = false;

    $("submitBtn").disabled = false;

    if (Date.now() < end) {
      timer();
    }
  }
}

/* BACK TO DASHBOARD */

$("backBtn").onclick = () => {
  show("appView");
  dashboard();
};

/* RESULTS */

async function results() {
  const out = $("resultsList");

  out.innerHTML = "";

  let found = false;

  const ts = await getDocs(collection(db, "tests"));

  for (const t of ts.docs) {
    const as = await getDocs(
      collection(db, "tests", t.id, "attempts")
    );

    as.forEach(a => {
      found = true;

      const d = a.data();

      const row = document.createElement("div");

      row.className = "result";

      row.textContent =
        `${t.data().title} · ${d.email || d.uid} · ${d.score} marks`;

      out.append(row);
    });
  }

  if (!found) {
    out.textContent = "No submitted results yet.";
  }
}
