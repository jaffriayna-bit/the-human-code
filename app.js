const API = "https://ebygvxayxgugnbplqbnt.supabase.co/functions/v1/human-code-api";
const SUPABASE_URL = "https://ebygvxayxgugnbplqbnt.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVieWd2eGF5eGd1Z25icGxxYm50Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MTczNTYsImV4cCI6MjExMTE5MzM1Nn0.IJCYoTKlN7OW1bFsy90zbdXgHGeggTnlSz01OWkB3ds";
const timeoutFetch = async (input, init = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  if (init.signal) {
    if (init.signal.aborted) controller.abort();
    else init.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};
const authClient = window.supabase?.createClient ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
  global: { fetch: timeoutFetch }
}) : null;
const $ = (id) => document.getElementById(id);
let lang = "en", questions = [], answers = {}, index = 0, scanId = "", sessionToken = "";
const romanQuestions = [
"Jab plans achanak change ho jayein, aap ka pehla response kya hota hai?",
"Jab aap koi important decision lete hain, sab se zyada kis cheez par rely karte hain?",
"Jab koi aap ko unexpected criticism de, aam tor par kya hota hai?",
"Jab aap emotionally overwhelmed feel karte hain, sab se pehle kya karte hain?",
"Group conversation mein aap ko kaunsa role natural lagta hai?",
"Jab aap ka koi close person kam response deta hai, aap kya karte hain?",
"Unfamiliar challenge ka samna ho to aage barhne mein kya help karta hai?",
"Jab koi aap se aapki capacity se zyada maange, aap kaise respond karte hain?",
"Disagreement ke baad aap ke liye sab se important kya hota hai?",
"Kisi difficult experience ko yaad karte hue aap kis cheez par focus karte hain?"
];
const romanOptions = [
["Main jaldi adjust karke doosra raasta dekhta/dekhti hoon.","Pehle unsettled feel hota hai, phir adapt karta/karti hoon.","Mujhe change samajhne ke liye waqt chahiye.","Main original plan wapas lane ki koshish karta/karti hoon."],
["Facts aur careful comparison.","Apni intuition aur first impression.","Trusted logon ki advice.","Situation ke mutabiq in sab ka mix."],
["Feedback useful hai ya nahi, sochta/sochti hoon.","Affect hota/hoti hoon magar aksar chup rehta/rehti hoon.","Samajhne ke liye questions poochta/poochti hoon.","Defensive ho jata/jati hoon ya distance leta/leti hoon."],
["Ruk kar apni feeling identify karta/karti hoon.","Kisi trusted person se baat karta/karti hoon.","Khud ko busy rakhta/rakhti hoon.","Akele space le kar process karta/karti hoon."],
["Pehle observe aur listen karta/karti hoon.","Naturally conversation guide karta/karti hoon.","Interest ho to contribute karta/karti hoon.","Sab ko included feel karwane ki koshish karta/karti hoon."],
["Space de kar context ka wait karta/karti hoon.","Direct check-in karta/karti hoon.","Sochta/sochti hoon ke shayad kuch change hua.","Communication clear hone tak distance match karta/karti hoon."],
["Research aur step-by-step plan.","Chhota step le kar seekhna.","Kisi ki guidance ya reassurance.","Jab tak certainty na ho, wait."],
["Apni limits clearly explain karta/karti hoon.","Inconvenient ho tab bhi agree kar leta/leti hoon.","No kehna mushkil lagta hai.","Manageable alternative offer karta/karti hoon."],
["Ek doosre ka perspective samajhna.","Issue jaldi resolve karna.","Baat se pehle calm hone ka waqt.","Meri baat genuinely suni jaye."],
["Jo seekha aur next time kya different karoon.","Is experience ne mujhe kaise affect kiya.","Doosre log kya soch rahe honge.","Aage barhna, us mein atke na rehna."]
];
const copy = {
en:{intro:"Explore how you respond to everyday situations through a short, private self-reflection experience.",begin:"Begin your reflection",next:"Continue →",back:"← Back",finish:"Complete reflection",required:"Please choose an answer to continue.",saving:"Saving your response…",failed:"Something went wrong. Please try again.",consent:"I agree that my de-identified responses may be used for research. Optional.",notice:"This is a reflective, non-clinical self-assessment. It is not a diagnosis or a validated psychometric test.",prompts:["Which response felt most natural to you, and why?","Did any answer change depending on the situation or person involved?","What is one small behavior you would like to observe more consciously?"]},
ur:{intro:"Rozmarra situations mein aap ka response samajhne ke liye ek short aur private self-reflection experience.",begin:"Reflection shuru karein",next:"Aage barhein →",back:"← Wapas",finish:"Reflection complete karein",required:"Aage barhne ke liye ek jawab select karein.",saving:"Aap ka jawab save ho raha hai…",failed:"Kuch masla hua. Dobara koshish karein.",consent:"Main razamand hoon ke meri pehchan ke baghair responses research mein use ho sakte hain. Yeh optional hai.",notice:"Yeh sirf self-reflection hai, diagnosis ya validated psychological test nahi.",prompts:["Kaunsa response aap ko sab se natural laga, aur kyun?","Kya kisi situation ya person ke mutabiq aap ka jawab badalta hai?","Kaunsi chhoti behavior ko aap zyada consciously observe karna chahenge?"]}
};

const adminPanel = $("adminPanel");
const passwordTools = $("passwordTools");
const recoveryForm = $("recoveryForm");
const setPasswordForm = $("setPasswordForm");
function showSetPassword(message="") {
  passwordTools.classList.remove("hidden");
  recoveryForm.classList.add("hidden");
  setPasswordForm.classList.remove("hidden");
  $("passwordMessage").textContent = message;
}
if (authClient) {
  authClient.auth.onAuthStateChange((event, session) => {
    const authType = new URLSearchParams(location.hash.slice(1)).get("type");
    if (event === "PASSWORD_RECOVERY" ||
        ((event === "SIGNED_IN" || event === "INITIAL_SESSION") &&
         (authType === "invite" || authType === "recovery"))) {
      showSetPassword("Invitation/reset link verified. Ab apna naya password set karein.");
    }
  });
}
$("forgotPassword").addEventListener("click", () => {
  passwordTools.classList.remove("hidden");
  recoveryForm.classList.remove("hidden");
  setPasswordForm.classList.add("hidden");
  $("passwordMessage").textContent = "";
});
recoveryForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  $("passwordMessage").textContent = "Sending password reset email…";
  try {
    const email = $("recoveryEmail").value.trim();
    const { error } = await authClient.auth.resetPasswordForEmail(email, {
      redirectTo: "https://jaffriayna-bit.github.io/the-human-code/"
    });
    if (error) throw error;
    $("passwordMessage").textContent = "Reset email sent. Inbox check karein.";
  } catch (err) {
    $("passwordMessage").textContent = err.message || "Could not send reset email.";
  }
});
setPasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = $("newPassword").value;
  if (password.length < 8) {
    $("passwordMessage").textContent = "Password kam az kam 8 characters ka hona chahiye.";
    return;
  }
  if (password !== $("confirmNewPassword").value) {
    $("passwordMessage").textContent = "Dono passwords match nahi karte.";
    return;
  }
  $("passwordMessage").textContent = "Saving new password…";
  try {
    const { error } = await authClient.auth.updateUser({ password });
    if (error) throw error;
    $("passwordMessage").textContent = "Password updated. Ab Owner Login mein sign in kar sakti hain.";
    $("adminPassword").value = "";
    setPasswordForm.classList.add("hidden");
  } catch (err) {
    $("passwordMessage").textContent = err.message || "Password update failed.";
  }
});

$("adminOpen").addEventListener("click",()=>{adminPanel.classList.toggle("hidden");});
async function signInOwner(){
 const button=$("adminSignIn");
 const errorBox=$("adminError");
 const email=$("adminEmail").value.trim();
 const password=$("adminPassword").value;
 if(!email || !password){errorBox.textContent="Please enter your email and password.";return;}
 if(!authClient){errorBox.textContent="Secure login library did not load. Please refresh and try again.";return;}
 button.disabled=true;
 button.textContent="Signing in…";
 errorBox.textContent="Connecting securely…";
 try {
  const {data,error}=await authClient.auth.signInWithPassword({email,password});
  if(error) throw error;
  errorBox.textContent="Checking owner permissions…";
  const {data:role,error:roleError}=await authClient.from("user_roles").select("role,is_active").eq("user_id",data.user.id).maybeSingle();
  if(roleError) throw roleError;
  if(!role || !["owner","staff"].includes(role.role) || !role.is_active){await authClient.auth.signOut();throw new Error("This account does not have active dashboard access.");}
  $("adminLogin").classList.add("hidden"); $("adminDashboard").classList.remove("hidden");
  $("adminWelcome").textContent="Signed in as "+data.user.email+" · "+(role.role==="owner"?"Owner":"Staff");
  $("staffTools").classList.toggle("hidden",role.role!=="owner");
  errorBox.textContent="";
  await loadAdminDashboard();
 } catch(err){
  errorBox.textContent=err.name==="AbortError"?"Connection timed out. Check internet and try again.":(err.message||"Sign-in failed. Please try again.");
 } finally {
  button.disabled=false;
  button.textContent="Sign in securely";
 }
}
$("adminSignIn").addEventListener("click",signInOwner);
$("adminLogin").addEventListener("submit",(e)=>{e.preventDefault();signInOwner();});

async function adminApi(payload){
 const {data:{session}}=await authClient.auth.getSession();
 if(!session?.access_token) throw new Error("Session expired. Sign in again.");
 const response=await fetch(API,{method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_ANON_KEY,"Authorization":"Bearer "+session.access_token},body:JSON.stringify(payload)});
 const data=await response.json();
 if(!response.ok) throw new Error(data.error||"Admin request failed.");
 return data;
}
function el(tag,cls,textValue){
 const node=document.createElement(tag);
 if(cls) node.className=cls;
 if(textValue!==undefined) node.textContent=String(textValue);
 return node;
}
async function loadAdminDashboard(){
 $("reportsMessage").textContent="Loading private records…";
 $("reportsList").replaceChildren();
 try{
  const data=await adminApi({action:"admin_list"});
  const completed=data.reports.filter(r=>r.status==="completed").length;
  const consented=data.reports.filter(r=>r.consented_to_research===true).length;
  $("adminStats").textContent="Total records: "+data.reports.length+" · Completed: "+completed+" · Optional research consent: "+consented;
  renderReports(data.reports);
  if(data.role==="owner") renderStaff(data.staff||[]);
  $("reportsMessage").textContent=data.role==="staff"?(data.message||"Staff access is limited. Reflection records are owner-only."):(data.reports.length?"Showing the latest "+data.reports.length+" records.":"No reflection records yet.");
 }catch(err){$("reportsMessage").textContent=err.message||"Could not load records.";}
}
function renderReports(reports){
 const root=$("reportsList");root.replaceChildren();
 reports.forEach((report)=>{
  const card=el("article","admin-record");
  const head=el("div","record-head");
  head.append(el("strong","",report.status==="completed"?"Completed reflection":"In progress"),el("span","",new Date(report.started_at).toLocaleString()));
  card.append(head);
  const meta=el("p","record-meta","Language: "+(report.language||"en")+" · Research consent: "+(report.consented_to_research?"Yes":"No"));
  card.append(meta);
  if(report.result){
   card.append(el("h4","",report.result.profile_label||"Behavioral Snapshot"));
   card.append(el("p","",report.result.summary||""));
   const dimensions=el("div","report-dimensions");
   Object.entries(report.result.dimension_scores||{}).forEach(([key,value])=>{
    const item=el("div","report-dimension");
    item.append(el("strong","",key.replaceAll("_"," ")),el("span","",value?.response||""));
    dimensions.append(item);
   });
   card.append(dimensions);
   if(report.answers?.length){
    const details=el("details","");
    details.open=true;
    details.append(el("summary","","View submitted answers"));
    const list=el("ol","");
    report.answers.forEach(a=>{
     const q=a.assessment_questions||{};
     const questionText=a.question_prompt||q.prompt||("Question "+(a.question_order||list.children.length+1));
     const answerText=a.answer_text||(typeof a.answer==="string"?a.answer:(a.answer?.value||""));
     list.append(el("li","",questionText+": "+(answerText||"Answer unavailable")));
    });
    details.append(list);card.append(details);
   }
  }else card.append(el("p","record-meta","This reflection has not been completed."));
  root.append(card);
 });
}
function renderStaff(staff){
 const root=$("staffList");root.replaceChildren();
 if(!staff.length){root.append(el("p","record-meta","No staff accounts yet."));return;}
 staff.forEach(person=>{
  const row=el("div","staff-row");
  const info=el("div","");
  info.append(el("strong","",person.email),el("span","record-meta",person.is_active?"Active access":"Access paused"));
  const toggle=el("button","ghost",person.is_active?"Pause access":"Reactivate");
  toggle.type="button";
  toggle.addEventListener("click",async()=>{
   toggle.disabled=true;
   try{await adminApi({action:"admin_set_staff_active",user_id:person.user_id,is_active:!person.is_active});await loadAdminDashboard();}
   catch(err){$("staffMessage").textContent=err.message||"Could not update staff access.";toggle.disabled=false;}
  });
  row.append(info,toggle);root.append(row);
 });
}
$("refreshReports").addEventListener("click",loadAdminDashboard);

$("exportResearch").addEventListener("click",async()=>{
 const button=$("exportResearch"),message=$("exportMessage");
 button.disabled=true;message.textContent="Preparing consented, de-identified research export…";
 try{
  const data=await adminApi({action:"admin_export_research"});
  const file=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(file),link=document.createElement("a");
  link.href=url;link.download="human-code-consented-research-"+new Date().toISOString().slice(0,10)+".json";
  document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
  message.textContent="Export ready: "+data.count+" completed, consented records. No names, emails, session IDs or participant timestamps are included.";
 }catch(err){message.textContent=err.message||"Research export could not be prepared.";}
 finally{button.disabled=false;}
});

$("staffInviteForm").addEventListener("submit",async(e)=>{
 e.preventDefault();const email=$("staffEmail").value.trim();
 $("staffMessage").textContent="Sending secure invitation…";
 const button=$("staffInviteForm").querySelector("button");button.disabled=true;
 try{await adminApi({action:"admin_invite_staff",email});$("staffEmail").value="";$("staffMessage").textContent="Invitation sent to "+email+". Staff role is ready when they accept and sign in.";await loadAdminDashboard();}
 catch(err){$("staffMessage").textContent=err.message||"Invitation could not be sent.";}
 finally{button.disabled=false;}
});

$("adminLogout").addEventListener("click",async()=>{await authClient.auth.signOut();$("adminDashboard").classList.add("hidden");$("adminLogin").classList.remove("hidden");$("adminPassword").value="";});

function tr(key){return copy[lang][key]||copy.en[key]}
async function api(payload){const response=await fetch(API,{method:"POST",headers:{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVieWd2eGF5eGd1Z25icGxxYm50Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MTczNTYsImV4cCI6MjExMTE5MzM1Nn0.IJCYoTKlN7OW1bFsy90zbdXgHGeggTnlSz01OWkB3ds","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVieWd2eGF5eGd1Z25icGxxYm50Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MTczNTYsImV4cCI6MjExMTE5MzM1Nn0.IJCYoTKlN7OW1bFsy90zbdXgHGeggTnlSz01OWkB3ds"},body:JSON.stringify(payload)});const data=await response.json();if(!response.ok)throw new Error(data.error||tr("failed"));return data}
function show(id){["intro","quiz","result"].forEach(x=>$(x).classList.toggle("hidden",x!==id))}
function setLanguage(){ $("lang").textContent=lang==="en"?"Roman Urdu":"English";$("introCopy").textContent=tr("intro");$("consentCopy").textContent=tr("consent");$("disclaimer").textContent=tr("notice");$("start").innerHTML=tr("begin")+" <span>→</span>";if(! $("quiz").classList.contains("hidden"))renderQuestion()}
function renderQuestion(){
 const q=questions[index], n=index+1;
 $("counter").textContent=(lang==="en"?"QUESTION ":"SAWAL ")+n+(lang==="en"?" OF ":" / ")+questions.length;
 $("percent").textContent=Math.round(n/questions.length*100)+"%";
 $("bar").style.width=(n/questions.length*100)+"%";
 $("question").textContent=lang==="ur"?(romanQuestions[index]||q.prompt):q.prompt;
 $("answers").replaceChildren();
 (q.options||[]).forEach((o,i)=>{const b=document.createElement("button");b.type="button";b.className="answer"+(answers[q.id]===o.value?" selected":"");const badge=document.createElement("span");badge.className="letter";badge.textContent=String.fromCharCode(65+i);const label=document.createElement("span");label.textContent=lang==="ur"?(romanOptions[index]?.[i]||o.label):o.label;b.append(badge,label);b.addEventListener("click",()=>{answers[q.id]=o.value;renderQuestion()});$("answers").append(b)});
 $("back").textContent=tr("back");$("next").textContent=index===questions.length-1?tr("finish"):tr("next");$("next").disabled=!answers[q.id];$("quizError").textContent="";
}
$("lang").addEventListener("click",()=>{lang=lang==="en"?"ur":"en";setLanguage()});
$("start").addEventListener("click",async()=>{ $("start").disabled=true;$("error").textContent="";try{const data=await api({action:"start",slug:"personality-hidden-behavioral-patterns",language:lang,consented_to_research:$("researchConsent").checked});scanId=data.scan_id;sessionToken=data.session_token;questions=data.questions;answers={};index=0;if(!questions.length)throw new Error("No questions are available yet.");show("quiz");renderQuestion()}catch(e){$("error").textContent=e.message||tr("failed")}finally{$("start").disabled=false}});
$("back").addEventListener("click",()=>{if(index>0){index--;renderQuestion()}else show("intro")});
$("next").addEventListener("click",async()=>{const q=questions[index];if(!answers[q.id]){$("quizError").textContent=tr("required");return}$("next").disabled=true;$("quizError").textContent=tr("saving");try{await api({action:"answer",scan_id:scanId,session_token:sessionToken,question_id:q.id,answer:{value:answers[q.id]}});if(index<questions.length-1){index++;renderQuestion();return}const data=await api({action:"complete",scan_id:scanId,session_token:sessionToken});renderResult(data.result)}catch(e){$("quizError").textContent=e.message||tr("failed");$("next").disabled=false}});
function renderResult(result){$("resultTitle").textContent=lang==="en"?result.profile_label:"Aap ka Behavioral Snapshot";$("summary").textContent=result.summary;$("dimensions").replaceChildren();Object.entries(result.dimension_scores||{}).forEach(([key,value])=>{const card=document.createElement("div");card.className="dimension";const title=document.createElement("strong");title.textContent=key.replaceAll("_"," ");const desc=document.createElement("span");desc.textContent=value.response;card.append(title,desc);$("dimensions").append(card)});$("prompts").replaceChildren();(lang==="ur"?copy.ur.prompts:result.recommendations||copy.en.prompts).forEach(p=>{const li=document.createElement("li");li.textContent=p;$("prompts").append(li)});show("result")}
$("restart").addEventListener("click",()=>{scanId="";sessionToken="";answers={};index=0;show("intro")});
$("year").textContent=new Date().getFullYear();setLanguage();
