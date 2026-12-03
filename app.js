import {initializeApp} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {getFirestore,collection,addDoc,getDocs,doc,getDoc,setDoc,serverTimestamp} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDAhf8-D9Iuu290MCDNA2ZsZ-Cr5ZQ4fgo",
  authDomain: "arunvskartikneet.firebaseapp.com",
  projectId: "arunvskartikneet",
  storageBucket: "arunvskartikneet.firebasestorage.app",
  messagingSenderId: "959137501629",
  appId: "1:959137501629:web:152e10ac989a279ebbc2d4"
};
const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let user=null,test=null,questions=[],answers={},idx=0,end=0,tick=null,importedQuestions=[],importedPages={};

function show(id){["loginView","appView","examView","resultView"].forEach(x=>$(x).classList.toggle("hide",x!==id))}
function say(id,s){$(id).textContent=s}
function date(v){return v?.toDate?v.toDate():new Date(v)}
function err(e){return e.code==="permission-denied"?"Permission denied: check both user UIDs in Firestore rules.":e.message||"Unexpected error."}
function dataUrlSize(s){return Math.ceil((s.length*3)/4)}
function canvasJpeg(canvas,maxWidth=900,quality=.48){
  const scale=Math.min(1,maxWidth/canvas.width),c=document.createElement("canvas");
  c.width=Math.round(canvas.width*scale);c.height=Math.round(canvas.height*scale);
  c.getContext("2d").drawImage(canvas,0,0,c.width,c.height);
  return c.toDataURL("image/jpeg",quality);
}

onAuthStateChanged(auth,async u=>{user=u;if(!u){$("userBox").classList.add("hide");show("loginView")}else{$("userBox").classList.remove("hide");$("userEmail").textContent=u.email;show("appView");await dashboard()}});
$("loginForm").onsubmit=async e=>{e.preventDefault();say("loginMessage","Signing in…");try{await signInWithEmailAndPassword(auth,$("email").value.trim(),$("password").value)}catch(e){say("loginMessage",err(e))}};
$("logoutBtn").onclick=()=>signOut(auth);$("refreshBtn").onclick=dashboard;

async function dashboard(){
  try{
    const snap=await getDocs(collection(db,"tests"));$("testList").innerHTML="";
    if(!snap.size)say("testList","No tests yet.");
    snap.docs.forEach(d=>{
      const t={id:d.id,...d.data()},el=document.createElement("div"),info=document.createElement("div"),h=document.createElement("b"),p=document.createElement("p"),b=document.createElement("button");
      el.className="test";h.textContent=t.title;p.textContent=`${t.questionCount} questions · ${t.durationMinutes} min · ${date(t.startAt).toLocaleString()}`;
      b.className="primary";b.textContent=Date.now()<date(t.startAt).getTime()?"Not started":"Take test";b.disabled=Date.now()<date(t.startAt).getTime();b.onclick=()=>begin(t.id);
      info.append(h,p);el.append(info,b);$("testList").append(el);
    });
    await results();
  }catch(e){say("testList",err(e))}
}

/* The uploaded paper is a scanned PDF. OCR is run locally in the browser.
   This first importer intentionally creates a review draft; do not publish until
   every OCR result and answer has been checked by an admin. */
$("processFilesBtn").onclick=async()=>{
  const pdfFile=$("paperPdf").files[0],keyFile=$("answerPhoto").files[0];
  if(!pdfFile||!keyFile){say("importMessage","Choose both the question-paper PDF and answer-key photo.");return}
  if(pdfFile.type!=="application/pdf"){say("importMessage","The question paper must be a PDF.");return}
  if(!window.pdfjsLib||!window.Tesseract){say("importMessage","PDF/OCR libraries did not load. Refresh and try again.");return}
  $("processFilesBtn").disabled=true;$("reviewArea").classList.add("hide");importedQuestions=[];importedPages={};
  try{
    window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    say("importMessage","Reading answer-key image…");
    const keyText=await Tesseract.recognize(keyFile,"eng");
    const answerMap=parseAnswerKey(keyText.data.text);
    say("importMessage","Opening PDF…");
    const pdf=await pdfjsLib.getDocument({data:await pdfFile.arrayBuffer()}).promise;
    const worker=await Tesseract.createWorker("eng");
    for(let pageNo=2;pageNo<=pdf.numPages;pageNo++){
      say("importMessage",`Reading page ${pageNo} of ${pdf.numPages}…`);
      const page=await pdf.getPage(pageNo),viewport=page.getViewport({scale:1.6});
      const canvas=document.createElement("canvas");canvas.width=viewport.width;canvas.height=viewport.height;
      await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
      // English is in the left half of this bilingual booklet. OCR that column only.
      const crop=document.createElement("canvas");crop.width=Math.floor(canvas.width*.51);crop.height=canvas.height;
      crop.getContext("2d").drawImage(canvas,0,0,crop.width,canvas.height,0,0,crop.width,canvas.height);
      const pageImage=canvasJpeg(crop,850,.42);
      const ocr=await worker.recognize(crop);
      const found=parseQuestionsFromPage(ocr.data.text,pageNo,pageImage,answerMap);
      found.forEach(q=>importedQuestions.push(q));
      if(found.length)importedPages[String(pageNo)]=pageImage;
    }
    await worker.terminate();
    importedQuestions.sort((a,b)=>a.number-b.number);
    importedQuestions=importedQuestions.filter((q,i,a)=>a.findIndex(x=>x.number===q.number)===i);
    if(!importedQuestions.length)throw Error("OCR could not identify numbered questions. Try a clearer PDF scan.");
    renderReview(answerMap);
    $("reviewArea").classList.remove("hide");
    say("importMessage",`OCR finished. Found ${importedQuestions.length} question drafts. Review and correct them before publishing.`);
  }catch(e){say("importMessage","Import failed: "+err(e))}
  finally{$("processFilesBtn").disabled=false}
};

function parseAnswerKey(text){
  const map={};
  // OCR can misread the six-column key. This parser is a draft only; admins must verify.
  const lines=text.split(/\n/).map(x=>x.trim()).filter(Boolean);
  for(const line of lines){
    const re=/\b(\d{1,3})\s*[\.:)]?\s+(N\s*\/?\s*A|[1-4])\b/gi;let m;
    while((m=re.exec(line))!==null){const n=Number(m[1]);if(n>=1&&n<=180)map[n]=/^N/i.test(m[2])?null:Number(m[2])-1;}
  }
  return map;
}
function parseQuestionsFromPage(text,pageNo,pageImage,answerMap){
  const lines=text.split(/\n/).map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean),starts=[];
  lines.forEach((line,i)=>{const m=line.match(/^(\d{1,3})[\.\)]\s+(.+)/);if(m&&Number(m[1])>=1&&Number(m[1])<=180)starts.push({i,n:Number(m[1])})});
  const out=[];
  for(let k=0;k<starts.length;k++){
    const start=starts[k],endLine=starts[k+1]?.i??lines.length;
    const block=lines.slice(start.i,endLine).join(" ");
    const optRe=/\(?([1-4])\)?\s+(.+?)(?=\s+\(?[1-4]\)?\s+|$)/g,opts=[];let m;
    const body=block.replace(/^\d{1,3}[\.\)]\s*/,"");
    while((m=optRe.exec(body))!==null){const val=m[2].trim();if(val.length>0)opts[Number(m[1])-1]=val}
    const optionList=[0,1,2,3].map(i=>opts[i]||"");
    const subject=start.n<=45?"Physics":start.n<=90?"Chemistry":"Biology";
    const answer=answerMap[start.n]??null;
    out.push({number:start.n,subject,text:body.slice(0,1200),options:optionList,answer,pageNo,pageImage,needsReview:true});
  }
  return out;
}
function renderReview(answerMap){
  $("reviewSummary").textContent=`${importedQuestions.length} detected · ${Object.keys(answerMap).length} answer-key entries read. OCR is not guaranteed accurate.`;
  const list=$("reviewList");list.innerHTML="";
  importedQuestions.slice(0,180).forEach((q,i)=>{
    const card=document.createElement("article");card.className="review-card";
    const title=document.createElement("b");title.textContent=`Q${q.number} · ${q.subject} · PDF page ${q.pageNo}`;
    const ta=document.createElement("textarea");ta.rows=3;ta.value=q.text;ta.dataset.q=i;
    const ans=document.createElement("select");ans.dataset.answer=i;
    ["Unverified (no grace)","N/A (grace +4)","Option 1","Option 2","Option 3","Option 4"].forEach((v,j)=>{const o=document.createElement("option");o.value=j===0?"":j===1?"NA":String(j-2);o.textContent=v;ans.append(o)});
    if(q.answer!==null)ans.value=String(q.answer);
    const img=document.createElement("img");img.src=q.pageImage;img.className="review-image";img.alt=`Original PDF page ${q.pageNo}`;
    card.append(title,ta,document.createTextNode("Answer key (verify): "),ans,img);list.append(card);
  });
}
$("createTestBtn").onclick=async()=>{
  $("createTestBtn").disabled=true;
  try{
    const title=$("testTitle").value.trim(),startAt=new Date($("startAt").value),durationMinutes=Number($("duration").value);
    const reviewed=importedQuestions.slice(0,180).map((q,i)=>{
      const text=$("reviewList").querySelector(`textarea[data-q="${i}"]`).value.trim();
      const answerValue=$("reviewList").querySelector(`select[data-answer="${i}"]`).value;
      if(!text)throw Error(`Question ${q.number} has no text.`);
      if(q.options.some(x=>!x))throw Error(`Question ${q.number}: OCR did not confidently separate all four options. This importer needs manual correction before this question can be published.`);
      return {number:q.number,subject:q.subject,text,options:q.options,answer:answerValue===""?null:answerValue==="NA"?"NA":Number(answerValue),pageNo:q.pageNo};
    });
    if(!title||!Number.isFinite(startAt.getTime())||!durationMinutes)throw Error("Enter a test title, start time and duration.");
    const ref=await addDoc(collection(db,"tests"),{title,startAt,durationMinutes,questionCount:reviewed.length,createdBy:user.uid,createdAt:serverTimestamp()});
    // Keep each compressed original page image in its own Firestore document.
    for(const [pageNo,imageData] of Object.entries(importedPages)){
      if(dataUrlSize(imageData)>850000)throw Error(`Page ${pageNo} image is too large for the free Firestore document limit. Lower image quality or resolution.`);
      await setDoc(doc(db,"tests",ref.id,"pages",pageNo),{imageData});
    }
    await setDoc(doc(db,"tests",ref.id,"content","questions"),{items:reviewed.map(({answer,...q})=>q)});
    await setDoc(doc(db,"answerKeys",ref.id),{answers:reviewed.map(q=>q.answer)});
    say("createMessage",`Created ${title} with ${reviewed.length} reviewed questions.`);
    await dashboard();
  }catch(e){say("createMessage",err(e))}
  finally{$("createTestBtn").disabled=false}
};

async function begin(id){
  try{
    const s=await getDoc(doc(db,"tests",id));test={id,...s.data()};
    const q=await getDoc(doc(db,"tests",id,"content","questions"));questions=q.data()?.items||[];
    if(!questions.length)throw Error("No questions in this test.");
    if(Date.now()<date(test.startAt).getTime())throw Error("Exam has not started.");
    const old=await getDoc(doc(db,"tests",id,"attempts",user.uid));if(old.exists())throw Error("You have already submitted this test.");
    answers={};idx=0;end=Date.now()+test.durationMinutes*60000;$("examTitle").textContent=test.title;show("examView");render();timer();
  }catch(e){alert(err(e))}
}
async function render(){
  const q=questions[idx];$("questionSubject").textContent=q.subject;$("questionCount").textContent=`Question ${idx+1} of ${questions.length}`;
  $("questionText").textContent=q.text;$("options").innerHTML="";
  q.options.forEach((v,i)=>{const l=document.createElement("label");l.className="option"+(answers[idx]===i?" selected":"");const r=document.createElement("input");r.type="radio";r.name="answer";r.checked=answers[idx]===i;r.onchange=()=>{answers[idx]=i;render()};l.append(r,document.createTextNode(String.fromCharCode(65+i)+". "+v));$("options").append(l)});
  const img=$("questionPageImage");img.classList.add("hide");img.removeAttribute("src");
  if(q.pageNo){try{const p=await getDoc(doc(db,"tests",test.id,"pages",String(q.pageNo)));if(p.exists()){img.src=p.data().imageData;img.classList.remove("hide")}}catch(e){console.warn("Could not load original page image",e)}}
  $("prevBtn").disabled=idx===0;$("nextBtn").textContent=idx===questions.length-1?"Last question":"Next";$("palette").innerHTML="";
  questions.forEach((_,i)=>{const b=document.createElement("button");b.textContent=i+1;if(answers[i]!==undefined)b.classList.add("answered");if(i===idx)b.classList.add("current");b.onclick=()=>{idx=i;render()};$("palette").append(b)});
}
$("prevBtn").onclick=()=>{if(idx>0){idx--;render()}};
$("nextBtn").onclick=()=>{if(idx<questions.length-1){idx++;render()}};
function timer(){clearInterval(tick);const run=()=>{const left=Math.max(0,end-Date.now());$("timer").textContent=`${String(Math.floor(left/60000)).padStart(2,"0")}:${String(Math.floor(left%60000/1000)).padStart(2,"0")}`;if(!left){clearInterval(tick);submit(true)}};run();tick=setInterval(run,1000)}
$("submitBtn").onclick=()=>{if(confirm("Submit now? You cannot change answers after submission."))submit(false)};
async function submit(auto){
  clearInterval(tick);

  try {
    const k = await getDoc(doc(db,"answerKeys",test.id));
    if(!k.exists()) throw Error("Answer key not found.");

    const keys = k.data().answers;
    if(!Array.isArray(keys)) throw Error("Invalid answer key.");

    let correct = 0;
    let incorrect = 0;
    let attempted = 0;
    let unanswered = 0;
    let graceQuestions = 0;

    questions.forEach((q,i)=>{
      const key = keys[i];

      if(key === "NA"){
        graceQuestions++;
      } else if(key === null || key === undefined){
        // Unverified: excluded from scoring.
      } else if(answers[i] !== undefined){
        attempted++;
        if(answers[i] === key) correct++;
        else incorrect++;
      } else {
        unanswered++;
      }
    });

    const graceMarks = graceQuestions * 4;
    const score = correct * 4 - incorrect + graceMarks;

    await setDoc(
      doc(db,"tests",test.id,"attempts",user.uid),
      {
        answers,
        score,
        correct,
        incorrect,
        attempted,
        unanswered,
        graceQuestions,
        graceMarks,
        submittedAt:serverTimestamp()
      }
    );

    say("resultSummary",
      `${correct} correct · ${incorrect} incorrect · ${unanswered} unanswered · ${graceQuestions} N/A questions · ${graceMarks} grace marks · Total: ${score}`
    );

    show("resultView");

  } catch(e) {
    alert("Submission failed: "+err(e));
  }
}
    say("resultSummary",`${correct} correct · ${attempted-correct} incorrect · ${questions.length-attempted} unanswered · Score: ${score}`);show("resultView");
  }catch(e){alert("Submission failed: "+err(e))}
}
$("backBtn").onclick=()=>{show("appView");dashboard()};
async function results(){
  const out=$("resultsList");out.innerHTML="";let found=false;const ts=await getDocs(collection(db,"tests"));
  for(const t of ts.docs){const as=await getDocs(collection(db,"tests",t.id,"attempts"));as.forEach(a=>{found=true;const d=a.data(),row=document.createElement("div");row.className="result";row.textContent=`${t.data().title} · ${d.email||d.uid} · ${d.score} marks`;out.append(row)})}
    if(!found)out.textContent="No submitted results yet.";
  }
}
