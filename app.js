const API = "https://ebygvxayxgugnbplqbnt.supabase.co/functions/v1/human-code-api";
const SUPABASE_URL = "https://ebygvxayxgugnbplqbnt.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_kL4IdLjQMb4vkJd8bQbOuQ_3Iz0NUHo";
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


const adminCopy = {
 en:{private:"PRIVATE ACCESS",adminTitle:"THE HUMAN CODE — Admin",email:"Email",password:"Password",passwordPlaceholder:"Enter your password",signIn:"Sign in securely",forgot:"Forgot password / Set password",accountEmail:"Account email",sendReset:"Send reset email",newPassword:"New password",confirmPassword:"Confirm new password",savePassword:"Save new password",access:"Access overview",loading:"Loading…",staffAccess:"Staff access",staffPlaceholder:"colleague@example.com",sendInvite:"Send invitation",researchExport:"Research data export",exportNote:"Only completed reflections with optional research consent will be exported. Names, emails, session IDs, and participant timestamps are excluded.",exportButton:"Export consented research data",records:"Reflection records",privateView:"This is a private dashboard. Records contain anonymous responses; staff cannot manage accounts.",refresh:"Refresh records",signOut:"Sign out",total:"Total records",completed:"Completed",consent:"Optional research consent",language:"Language",yes:"Yes",no:"No",insightsTitle:"Question-wise research overview",insightsNote:"Aggregated answer patterns from completed reflections with optional research consent only.",noResearch:"No consented completed responses are available for this overview.",responseCount:"Responses",submitted:"Submitted answers",completedLabel:"Completed reflection",snapshot:"Response snapshot",inProgress:"In progress",notCompleted:"This reflection has not been completed.",noStaff:"No staff accounts yet.",active:"Active access",paused:"Access paused",pause:"Pause access",reactivate:"Reactivate",latest:"Showing the latest",recordsSuffix:"records.",none:"No reflection records yet.",loadingRecords:"Loading private records…",staffLimited:"Staff access is limited. Only the owner can view reflection records.",staff:"Staff",owner:"Owner",resetSent:"Reset email sent. Check your inbox.",inviteSent:"Invitation sent to",inviteReady:"Staff role is ready when they accept and sign in.",exportReady:"Export ready:",exportSuffix:"completed, consented records. Names, emails, session IDs, and participant timestamps are excluded.",signing:"Signing in…",connecting:"Connecting securely…",checking:"Checking owner permissions…"},
 ur:{private:"PRIVATE ACCESS",adminTitle:"THE HUMAN CODE — Admin",email:"Email",password:"Password",passwordPlaceholder:"Password enter karein",signIn:"Secure sign in",forgot:"Password bhool gaye? / Set password",accountEmail:"Account email",sendReset:"Reset email bhejein",newPassword:"Naya password",confirmPassword:"Naye password ki tasdeeq",savePassword:"Naya password save karein",access:"Access ki tafseel",loading:"Load ho raha hai…",staffAccess:"Staff access",staffPlaceholder:"colleague@example.com",sendInvite:"Invitation bhejein",researchExport:"Research data export",exportNote:"Sirf completed reflections export honge jin mein optional research consent diya gaya ho. Names, emails, session IDs aur participant timestamps shamil nahi honge.",exportButton:"Consented research data export karein",records:"Reflection records",privateView:"Yeh private dashboard hai. Records anonymous responses hain; staff accounts manage nahi kar sakta.",refresh:"Records refresh karein",signOut:"Sign out",total:"Total records",completed:"Completed",consent:"Optional research consent",language:"Zabaan",yes:"Haan",no:"Nahi",insightsTitle:"Sawal ke hisaab se research overview",insightsNote:"Is overview mein sirf completed reflections ke woh combined jawab hain jin ke liye optional research consent diya gaya tha.",noResearch:"Is overview ke liye abhi consented completed responses available nahi hain.",responseCount:"Jawabat",submitted:"Diye gaye jawab",completedLabel:"Mukammal reflection",snapshot:"Aap ka response snapshot",inProgress:"Abhi jari hai",notCompleted:"Yeh reflection abhi complete nahi hui.",noStaff:"Abhi koi staff account nahi.",active:"Access active hai",paused:"Access pause hai",pause:"Access pause karein",reactivate:"Access dobara active karein",latest:"Latest",recordsSuffix:"records show ho rahe hain.",none:"Abhi koi reflection record nahi.",loadingRecords:"Private records load ho rahe hain…",staffLimited:"Staff ka access limited hai. Reflection records sirf owner dekh sakta hai.",staff:"Staff",owner:"Owner",resetSent:"Reset email bhej di gayi hai. Inbox check karein.",inviteSent:"Invitation bhej di gayi:",inviteReady:"Accept karke sign in karne par staff access active ho jayega.",exportReady:"Export ready:",exportSuffix:"completed, consented records. Names, emails, session IDs aur participant timestamps shamil nahi hain.",signing:"Sign in ho raha hai…",connecting:"Secure connection ban raha hai…",checking:"Owner permissions check ho rahi hain…"}
};
function ta(key){return adminCopy[lang][key]||adminCopy.en[key]}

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
      showSetPassword(lang==="ur"?"Invitation/reset link verify ho gaya. Ab naya password set karein.":"Invitation/reset link verified. Set your new password.");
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
  $("passwordMessage").textContent = lang==="ur"?"Password reset email bheji ja rahi hai…":"Sending password reset email…";
  try {
    const email = $("recoveryEmail").value.trim();
    const { error } = await authClient.auth.resetPasswordForEmail(email, {
      redirectTo: "https://jaffriayna-bit.github.io/the-human-code/"
    });
    if (error) throw error;
    $("passwordMessage").textContent = ta("resetSent");
  } catch (err) {
    $("passwordMessage").textContent = err.message || "Could not send reset email.";
  }
});
setPasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = $("newPassword").value;
  if (password.length < 8) {
    $("passwordMessage").textContent = lang==="ur"?"Password kam az kam 8 characters ka hona chahiye.":"Password must be at least 8 characters.";
    return;
  }
  if (password !== $("confirmNewPassword").value) {
    $("passwordMessage").textContent = lang==="ur"?"Dono passwords match nahi karte.":"The passwords do not match.";
    return;
  }
  $("passwordMessage").textContent = lang==="ur"?"Naya password save ho raha hai…":"Saving new password…";
  try {
    const { error } = await authClient.auth.updateUser({ password });
    if (error) throw error;
    $("passwordMessage").textContent = lang==="ur"?"Password update ho gaya. Ab Owner Login mein sign in karein.":"Password updated. You can now sign in.";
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
 if(!email || !password){errorBox.textContent=lang==="ur"?"Email aur password enter karein.":"Please enter your email and password.";return;}
 if(!authClient){errorBox.textContent=lang==="ur"?"Secure login load nahi hua. Page refresh karke dobara try karein.":"Secure login library did not load. Please refresh and try again.";return;}
 button.disabled=true;
 button.textContent=ta("signing");
 errorBox.textContent=ta("connecting");
 try {
  const {data,error}=await authClient.auth.signInWithPassword({email,password});
  if(error) throw error;
  errorBox.textContent=ta("checking");
  const {data:role,error:roleError}=await authClient.from("user_roles").select("role,is_active").eq("user_id",data.user.id).maybeSingle();
  if(roleError) throw roleError;
  if(!role || !["owner","staff"].includes(role.role) || !role.is_active){await authClient.auth.signOut();throw new Error("This account does not have active dashboard access.");}
  $("adminLogin").classList.add("hidden"); $("adminDashboard").classList.remove("hidden");
  $("adminWelcome").textContent="Signed in as "+data.user.email+" · "+(role.role==="owner"?ta("owner"):ta("staff"));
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
 $("reportsMessage").textContent=ta("loadingRecords");
 $("reportsList").replaceChildren();
 try{
  const data=await adminApi({action:"admin_list"});
  const completed=data.reports.filter(r=>r.status==="completed").length;
  const consented=data.reports.filter(r=>r.consented_to_research===true).length;
  $("adminStats").textContent=ta("total")+": "+data.reports.length+" · "+ta("completed")+": "+completed+" · "+ta("consent")+": "+consented;
  renderReports(data.reports);renderResearchInsights(data.reports);
  if(data.role==="owner") await loadQuestionRequests();
  if(data.role==="owner") renderStaff(data.staff||[]);
  $("reportsMessage").textContent=data.role==="staff"?(data.message||ta("staffLimited")):(data.reports.length?ta("latest")+" "+data.reports.length+" "+ta("recordsSuffix"):ta("none"));
 }catch(err){$("reportsMessage").textContent=err.message||"Could not load records.";}
}

async function loadQuestionRequests(){
 const root=$("questionReviewList"); if(!root)return;
 root.replaceChildren();
 try{
  const data=await adminApi({action:"admin_question_list"});
  if(!data.questions?.length){root.append(el("p","record-meta","No questions submitted yet."));return;}
  data.questions.forEach(q=>{
   const card=el("article","admin-record");
   card.append(el("strong","", "Request "+q.id.slice(0,8).toUpperCase()));
   card.append(el("p","",q.question));
   card.append(el("p","record-meta","Language: "+(q.language==="ur"?"Roman Urdu":"English")+" · Preferred format: "+(q.preferred_session_mode==="voice_messages"?"Voice Messages":"Audio-only Voice Call")+" · Status: "+q.status));
   card.append(el("p","record-meta",new Date(q.created_at).toLocaleString()));
   const note=document.createElement("textarea");note.rows=2;note.maxLength=1000;note.placeholder="Optional review note";note.value=q.review_note||"";
   const payment=document.createElement("textarea");payment.rows=2;payment.maxLength=1500;payment.placeholder="Payment instructions (only for approved questions)";payment.value=q.payment_instructions||"";
   const sessionInfo=document.createElement("textarea");sessionInfo.rows=2;sessionInfo.maxLength=2000;sessionInfo.placeholder="Private session instructions (shown only after payment is confirmed)";sessionInfo.value=q.session_instructions||"";
   card.append(note,payment,sessionInfo);
   const actions=el("div","quizfoot");
   const addAction=(label,status)=>{const b=el("button","ghost",label);b.type="button";b.addEventListener("click",async()=>{
    b.disabled=true;
    try{await adminApi({action:"admin_question_update",request_id:q.id,status,review_note:note.value,payment_instructions:payment.value,session_instructions:sessionInfo.value});await loadQuestionRequests();}
    catch(err){$("questionReviewMessage").textContent=err.message||"Could not update request.";b.disabled=false;}
   });actions.append(b);};
   if(q.status==="pending_review"){addAction("Approve", "approved");addAction("Reject","rejected");}
   if(q.status==="approved")addAction("Mark Payment Confirmed","payment_confirmed");
   if(q.status==="payment_confirmed")addAction("Mark Conversation Completed","conversation_completed");
   card.append(actions);
   if(q.question_audio_url){const questionAudio=el("div","voice-message");questionAudio.append(el("strong","","Voice question from user"));const player=document.createElement("audio");player.controls=true;player.src=q.question_audio_url;player.preload="none";questionAudio.append(player);card.append(questionAudio);}
   if(["payment_confirmed","conversation_completed"].includes(q.status)){
    const panel=el("div","admin-tools");panel.append(el("strong","","Private Conversation"));
    const textList=el("div","text-message-list");panel.append(el("h4","","Text Messages"),textList);
    const textInput=document.createElement("textarea");textInput.rows=2;textInput.maxLength=3000;textInput.placeholder="Write a private reply…";
    const textSend=voiceButton("Send text reply","primary");const textStatus=el("p","voice-status","");
    panel.append(textInput,textSend,textStatus);setupTextComposer(textInput,textSend,{owner:true,requestId:q.id,listRoot:textList,status:textStatus});
    const refreshText=voiceButton("Refresh text messages");refreshText.addEventListener("click",()=>renderTextMessages(textList,"admin_conversation_message_list",{request_id:q.id}));panel.append(refreshText);
    renderTextMessages(textList,"admin_conversation_message_list",{request_id:q.id});
    panel.append(el("h4","","Voice Messages"));const list=el("div","voice-list");panel.append(list);
    const refresh=voiceButton("Refresh voice messages");refresh.addEventListener("click",()=>renderVoiceList(list,"admin_voice_list",{request_id:q.id}));panel.append(refresh);
    if(q.status==="payment_confirmed"){const composer=el("div","");panel.append(composer);setupVoiceComposer(composer,{owner:true,requestId:q.id,listRoot:list});}
    else panel.append(el("p","record-meta","Conversation completed — listening only."));
    card.append(panel);
    const callPanel=el("div","call-panel");panel.append(callPanel);
    mountAudioCallPanel(callPanel,{requestId:q.id,owner:true});
    renderVoiceList(list,"admin_voice_list",{request_id:q.id});
   }
   root.append(card);
  });
 }catch(err){$("questionReviewMessage").textContent=err.message||"Could not load questions.";}
}
$("refreshQuestions")?.addEventListener("click",loadQuestionRequests);
let questionAudioBlob=null,questionAudioMime="",questionAudioDuration=0,questionRecorder=null,questionStream=null,questionChunks=[],questionStartedAt=0;
const questionStart=$("questionRecordStart"),questionStop=$("questionRecordStop"),questionClear=$("questionAudioClear"),questionPreview=$("questionAudioPreview"),questionAudioStatus=$("questionAudioStatus");
questionStart?.addEventListener("click",async()=>{
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){questionAudioStatus.textContent="Voice recording is not supported in this browser.";return;}
 try{
  questionStream=await navigator.mediaDevices.getUserMedia({audio:true});
  const types=["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus"],chosen=types.find(t=>MediaRecorder.isTypeSupported(t))||"";
  questionRecorder=chosen?new MediaRecorder(questionStream,{mimeType:chosen}):new MediaRecorder(questionStream);
  questionChunks=[];questionStartedAt=Date.now();
  questionRecorder.ondataavailable=e=>{if(e.data?.size)questionChunks.push(e.data);};
  questionRecorder.onstop=()=>{
   questionAudioMime=(questionRecorder?.mimeType||chosen||"audio/webm").split(";")[0];
   questionAudioBlob=new Blob(questionChunks,{type:questionAudioMime});
   questionAudioDuration=Math.max(1,Math.min(300,Math.round((Date.now()-questionStartedAt)/1000)));
   questionPreview.src=URL.createObjectURL(questionAudioBlob);questionPreview.classList.remove("hidden");
   questionAudioStatus.textContent="Voice question recorded ("+questionAudioDuration+" sec). You can listen before submitting.";
   questionClear.disabled=false;questionStart.disabled=false;questionStop.disabled=true;
   questionStream?.getTracks().forEach(t=>t.stop());questionStream=null;questionRecorder=null;
  };
  questionRecorder.start();questionStart.disabled=true;questionStop.disabled=false;questionAudioStatus.textContent="Recording… Maximum 5 minutes.";
  setTimeout(()=>{if(questionRecorder?.state==="recording"){questionAudioStatus.textContent="5-minute limit reached.";questionRecorder.stop();}},300000);
 }catch(err){questionAudioStatus.textContent=err.name==="NotAllowedError"?"Microphone permission was not granted.":"Could not start recording.";questionStream?.getTracks().forEach(t=>t.stop());questionStream=null;}
});
questionStop?.addEventListener("click",()=>{if(questionRecorder?.state==="recording")questionRecorder.stop();});
questionClear?.addEventListener("click",()=>{questionAudioBlob=null;questionAudioMime="";questionAudioDuration=0;questionPreview.pause();questionPreview.removeAttribute("src");questionPreview.classList.add("hidden");questionClear.disabled=true;questionAudioStatus.textContent="Voice recording removed. You can record again.";});
let questionTurnstileToken="";
let questionTurnstileWidget=null;
const QUESTION_TURNSTILE_SITE_KEY="REPLACE_WITH_CLOUDFLARE_TURNSTILE_SITE_KEY";
function initQuestionTurnstile(){
 const root=$("questionTurnstile");
 if(!root)return;
 if(!QUESTION_TURNSTILE_SITE_KEY||QUESTION_TURNSTILE_SITE_KEY.startsWith("REPLACE_")){
  root.textContent="Voice upload verification is not configured yet.";
  return;
 }
 if(!window.turnstile){root.textContent="Human verification is loading. Please wait.";return;}
 questionTurnstileWidget=window.turnstile.render(root,{
  sitekey:QUESTION_TURNSTILE_SITE_KEY,
  action:"question_voice_prepare",
  callback:(token)=>{questionTurnstileToken=token;},
  "expired-callback":()=>{questionTurnstileToken="";},
  "error-callback":()=>{questionTurnstileToken="";},
 });
}
window.onTurnstileLoaded=initQuestionTurnstile;
if(window.turnstile)initQuestionTurnstile();
async function uploadQuestionAudio(){
 if(!questionAudioBlob)return null;
 if(!questionTurnstileToken)throw new Error("Complete the human verification before uploading your voice question.");
 const turnstileToken=questionTurnstileToken;
 questionTurnstileToken="";
 let prep;
 try{
  prep=await api({action:"question_voice_prepare",mime_type:questionAudioMime,duration_seconds:questionAudioDuration,turnstile_token:turnstileToken});
  const {error}=await authClient.storage.from(VOICE_BUCKET).uploadToSignedUrl(prep.path,prep.token,questionAudioBlob,{contentType:questionAudioMime,upsert:false});
  if(error)throw error;
  return {question_audio_path:prep.path,question_audio_mime_type:questionAudioMime,question_audio_duration_seconds:questionAudioDuration};
 }finally{
  if(questionTurnstileWidget!==null)window.turnstile?.reset(questionTurnstileWidget);
 }
}
async function renderTextMessages(root,action,payload){
 root.replaceChildren(el("p","record-meta","Loading messages…"));
 try{
  const data=action.startsWith("admin_")?await adminApi({action,...payload}):await api({action,...payload});
  root.replaceChildren();
  if(!data.messages?.length){root.append(el("p","record-meta","No text messages yet."));return;}
  data.messages.forEach(m=>{const item=el("div","text-message");item.append(el("strong","",m.sender==="owner"?"Ayna":"You"),el("span","",m.message),el("p","record-meta",new Date(m.created_at).toLocaleString()));root.append(item);});
 }catch(err){root.replaceChildren(el("p","error",err.message||"Could not load messages."));}
}
function setupTextComposer(input,button,config){
 if(!input||!button)return;
 button.onclick=async()=>{const message=input.value.trim();if(!message)return;button.disabled=true;
  try{if(config.owner)await adminApi({action:"admin_conversation_message_send",request_id:config.requestId,message});else await api({action:"conversation_message_send",lookup_token:config.token,message});
   input.value="";await renderTextMessages(config.listRoot,config.owner?"admin_conversation_message_list":"conversation_message_list",config.owner?{request_id:config.requestId}:{lookup_token:config.token});
  }catch(err){config.status.textContent=err.message||"Message could not be sent.";}finally{button.disabled=false;}
 };
}
$("questionForm")?.addEventListener("submit",async(e)=>{
 e.preventDefault();const button=$("submitQuestion"),message=$("questionMessage"),question=$("questionText").value.trim();
 if(question.length<10&&!questionAudioBlob){message.textContent="Please write at least 10 characters or record a voice question.";return;}
 button.disabled=true;message.textContent="Submitting your question securely…";
 try{
  const audio=await uploadQuestionAudio();
  const data=await api({action:"question_submit",question,language:lang,preferred_session_mode:$("sessionMode").value,...(audio||{})});
  $("trackingCode").value=data.lookup_token;
  message.textContent="Submitted for Question Review. Save your private tracking code: "+data.lookup_token;
  $("questionText").value="";questionAudioBlob=null;questionPreview.pause();questionPreview.removeAttribute("src");questionPreview.classList.add("hidden");questionClear.disabled=true;questionAudioStatus.textContent="You can type, record up to 5 minutes, or do both.";
 }catch(err){message.textContent=err.message||"Could not submit your question.";}
 finally{button.disabled=false;}
});
$("trackQuestion")?.addEventListener("click",async()=>{
 const root=$("questionStatus");root.textContent="Checking…";
 try{
  const data=await api({action:"question_status",lookup_token:$("trackingCode").value.trim()});
  const q=data.request;root.textContent="Status: "+q.status.replaceAll("_"," ") + (q.review_note?" · Note: "+q.review_note:"") + (q.payment_instructions?" · Payment: "+q.payment_instructions:"");
 const area=$("privateSessionArea");area.classList.toggle("hidden",!["payment_confirmed","conversation_completed"].includes(q.status));
 if(!area.classList.contains("hidden")){
  const token=$("trackingCode").value.trim();
  $("privateSessionIntro").textContent="Your private conversation supports private text messages, recorded voice messages, and live audio-only calls. No video.";
  $("privateSessionInstructions").textContent=q.session_instructions||"Payment is confirmed. Your private conversation is now available.";
  await renderTextMessages($("clientTextList"),"conversation_message_list",{lookup_token:token});
  $("clientTextRefresh").onclick=()=>renderTextMessages($("clientTextList"),"conversation_message_list",{lookup_token:token});
  $("clientVoiceRefresh").onclick=()=>renderVoiceList($("clientVoiceList"),"voice_list",{lookup_token:token});
  setupTextComposer($("clientTextInput"),$("clientTextSend"),{token,listRoot:$("clientTextList"),status:$("questionStatus")});
  await renderVoiceList($("clientVoiceList"),"voice_list",{lookup_token:token});
  if(q.status==="payment_confirmed"){
   setupVoiceComposer($("clientVoiceComposer"),{token,listRoot:$("clientVoiceList"),owner:false});
  }else{
   $("clientVoiceComposer").replaceChildren(el("p","record-meta","Conversation completed — listening only."));
  }
  mountAudioCallPanel($("clientCallPanel"),{token,owner:false});
 }
 }catch(err){root.textContent=err.message||"Could not find this request.";}
});



const DAILY_CALL_SCRIPT="https://cdn.jsdelivr.net/npm/@daily-co/daily-js";
function loadDailySdk(){
 if(window.DailyIframe)return Promise.resolve(window.DailyIframe);
 if(window.__humanCodeDailyPromise)return window.__humanCodeDailyPromise;
 window.__humanCodeDailyPromise=new Promise((resolve,reject)=>{
  const script=document.createElement("script");script.src=DAILY_CALL_SCRIPT;script.async=true;
  script.onload=()=>window.DailyIframe?resolve(window.DailyIframe):reject(new Error("Audio call library did not load."));
  script.onerror=()=>reject(new Error("Could not load the audio call service. Check your internet."));
  document.head.append(script);
 });
 return window.__humanCodeDailyPromise;
}
async function mountAudioCallPanel(root,config){
 if(!root||root.dataset.callPanelReady==="1")return;
 root.dataset.callPanelReady="1";root.replaceChildren();
 root.append(el("h4","","Live Audio Call"),el("p","notice","Private audio-only call. Your microphone permission is needed when you join. Video is disabled."));
 const state=el("p","record-meta","Checking call status…"),controls=el("div","call-controls");
 if(config.owner){
  const check=voiceButton("Check calling connection","ghost");
  check.addEventListener("click",async()=>{
   check.disabled=true;state.textContent="Checking Daily.co connection…";
   try{await adminApi({action:"admin_daily_check"});state.textContent="Daily.co is connected. Audio calling is configured.";}
   catch(err){state.textContent=err.message||"Could not verify Daily.co connection.";}
   finally{check.disabled=false;}
  });
  root.append(check);
 }
 const start=voiceButton(config.owner?"Call client":"Start audio call","primary");
 const join=voiceButton("Join / Accept call","ghost"),mute=voiceButton("Mute microphone","ghost"),end=voiceButton("End call","ghost");
 join.disabled=true;mute.disabled=true;end.disabled=true;
 controls.append(start,join,mute,end);root.append(state,controls);
 let callObject=null,joined=false,muted=false,joining=false,ended=false,lastCall=null,pollHandle=null;
 const payload=config.owner?{request_id:config.requestId}:{lookup_token:config.token};
 const send=async(action)=>config.owner?adminApi({action,...payload}):api({action,...payload});
 const refresh=async()=>{
  try{
   const result=await send(config.owner?"admin_call_status":"call_status");lastCall=result.call;
   if(joined){state.textContent="You are connected to the audio call.";start.disabled=true;join.disabled=true;mute.disabled=false;end.disabled=false;return;}
   if(lastCall&&["ringing","active"].includes(lastCall.status)){
    state.textContent=lastCall.initiated_by===(config.owner?"owner":"client")?"Your call is waiting for the other participant.":"Incoming audio call — tap Join / Accept.";
    start.disabled=true;join.disabled=false;end.disabled=false;
   }else{
    state.textContent=lastCall?.status==="ended"?"The previous call has ended. You can start another call.":"No active call.";
    start.disabled=false;join.disabled=true;end.disabled=true;
   }
  }catch(err){state.textContent=err.message||"Could not check call status.";}
 };
 const leaveLocal=async()=>{
  if(callObject){try{await callObject.leave();}catch(_){}try{callObject.destroy();}catch(_){}}
  callObject=null;joined=false;muted=false;mute.textContent="Mute microphone";mute.disabled=true;end.disabled=true;
 };
 const joinCall=async()=>{
  if(joined||joining)return;joining=true;join.disabled=true;state.textContent="Connecting to the audio call…";
  try{
   const credentials=await send(config.owner?"admin_call_join":"call_join");
   const Daily=await loadDailySdk();
   callObject=Daily.createCallObject({audioSource:true,videoSource:false});
   callObject.on("joined-meeting",()=>{joined=true;joining=false;state.textContent="Connected — audio only. Video is disabled.";mute.disabled=false;end.disabled=false;start.disabled=true;join.disabled=true;});
   callObject.on("left-meeting",()=>{joined=false;joining=false;state.textContent="You left the audio call.";mute.disabled=true;end.disabled=true;start.disabled=false;join.disabled=true;});
   callObject.on("error",(event)=>{state.textContent=event?.errorMsg||"The audio call encountered an error.";});
   await callObject.join({url:credentials.room_url,token:credentials.token});
  }catch(err){joining=false;join.disabled=false;state.textContent=err.message||"Could not join the audio call.";if(callObject)await leaveLocal();}
 };
 start.addEventListener("click",async()=>{
  start.disabled=true;state.textContent="Starting a private audio call…";
  try{await send(config.owner?"admin_call_start":"call_start");await refresh();await joinCall();}
  catch(err){state.textContent=err.message||"Could not start the call.";start.disabled=false;await refresh();}
 });
 join.addEventListener("click",joinCall);
 mute.addEventListener("click",async()=>{
  if(!callObject||!joined)return;
  try{muted=!muted;await callObject.setLocalAudio(!muted);mute.textContent=muted?"Unmute microphone":"Mute microphone";}
  catch(err){state.textContent=err.message||"Could not change microphone state.";muted=!muted;}
 });
 end.addEventListener("click",async()=>{
  end.disabled=true;
  try{if(joined)await leaveLocal();await send(config.owner?"admin_call_end":"call_end");state.textContent="Call ended.";await refresh();}
  catch(err){state.textContent=err.message||"Could not end the call.";}
 });
 await refresh();
 pollHandle=window.setInterval(()=>{if(!joined&&!ended)refresh();},6000);
 root.addEventListener("DOMNodeRemoved",()=>{ended=true;if(pollHandle)clearInterval(pollHandle);if(joined)leaveLocal();},{once:true});
}

const VOICE_BUCKET="private-voice-messages";
function voiceButton(label,cls="ghost"){const b=el("button",cls,label);b.type="button";return b;}
async function renderVoiceList(root,action,payload){
 root.replaceChildren(el("p","record-meta","Loading private voice messages…"));
 try{
  const data=action==="admin_voice_list"?await adminApi({action,...payload}):await api({action,...payload});
  root.replaceChildren();
  if(!data.messages?.length){root.append(el("p","record-meta","No voice messages yet."));return;}
  data.messages.forEach(m=>{
   const item=el("div","voice-message");item.append(el("strong","",m.sender==="owner"?"Ayna":"You"));
   const audio=document.createElement("audio");audio.controls=true;audio.preload="none";audio.src=m.signed_url;
   item.append(audio,el("p","record-meta",new Date(m.created_at).toLocaleString()+" · "+m.duration_seconds+" sec"));root.append(item);
  });
 }catch(err){root.replaceChildren(el("p","error",err.message||"Could not load voice messages."));}
}
function setupVoiceComposer(root,config){
 root.replaceChildren();const wrap=el("div","voice-composer"),start=voiceButton("Start recording","primary"),stop=voiceButton("Stop and send recording"),status=el("p","voice-status","Recording limit: 5 minutes. Allow microphone access when asked.");
 stop.disabled=true;wrap.append(start,stop,status);root.append(wrap);
 let recorder=null,stream=null,chunks=[],startedAt=0,limitTimer=null;
 const release=()=>{if(limitTimer)clearTimeout(limitTimer);if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;recorder=null;};
 const send=async(blob,mime,duration)=>{
  status.textContent="Uploading your private voice message…";start.disabled=true;stop.disabled=true;
  try{
   const p={mime_type:mime,duration_seconds:duration};if(config.owner)p.request_id=config.requestId;else p.lookup_token=config.token;
   const prep=config.owner?await adminApi({action:"admin_voice_prepare",...p}):await api({action:"voice_prepare",...p});
   const {error}=await authClient.storage.from(VOICE_BUCKET).uploadToSignedUrl(prep.path,prep.token,blob,{contentType:mime,upsert:false});if(error)throw error;
   const data={storage_path:prep.path,mime_type:mime,duration_seconds:duration};if(config.owner)data.request_id=config.requestId;else data.lookup_token=config.token;
   if(config.owner)await adminApi({action:"admin_voice_commit",...data});else await api({action:"voice_commit",...data});
   status.textContent="Voice message sent.";
   await renderVoiceList(config.listRoot,config.owner?"admin_voice_list":"voice_list",config.owner?{request_id:config.requestId}:{lookup_token:config.token});
  }catch(err){status.textContent=err.message||"Voice message could not be sent.";}
  finally{start.disabled=false;stop.disabled=true;}
 };
 start.addEventListener("click",async()=>{
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status.textContent="Voice recording is not supported in this browser.";return;}
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:true});
   const types=["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus"],chosen=types.find(t=>MediaRecorder.isTypeSupported(t))||"";
   recorder=chosen?new MediaRecorder(stream,{mimeType:chosen}):new MediaRecorder(stream);chunks=[];startedAt=Date.now();
   recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
   recorder.onerror=()=>{status.textContent="Recording failed. Please try again.";release();start.disabled=false;stop.disabled=true;};
   recorder.onstop=async()=>{
    const mime=(recorder?.mimeType||chosen||"audio/webm").split(";")[0],blob=new Blob(chunks,{type:mime}),duration=Math.max(1,Math.min(300,Math.round((Date.now()-startedAt)/1000)));
    release();if(!blob.size){status.textContent="No audio was recorded.";start.disabled=false;stop.disabled=true;return;}
    if(blob.size>9*1024*1024){status.textContent="This recording is too large. Please record a shorter message.";start.disabled=false;stop.disabled=true;return;}
    await send(blob,mime,duration);
   };
   recorder.start();start.disabled=true;stop.disabled=false;status.textContent="Recording… Maximum 5 minutes.";
   limitTimer=setTimeout(()=>{if(recorder?.state==="recording")recorder.stop();},300000);
  }catch(err){status.textContent=err.name==="NotAllowedError"?"Microphone permission was not granted.":"Could not start recording. Please try again.";release();start.disabled=false;stop.disabled=true;}
 });
 stop.addEventListener("click",()=>{if(recorder?.state==="recording"){status.textContent="Finishing recording…";recorder.stop();}});
}

const romanDimensionLabels={boundaries:"Hudood muqarrar karna",adaptability:"Tabdeeli ke mutabiq dhalna", "coping style":"Jazbaat se deal karna", "social style":"Logon ke saath rawayya", "conflict style":"Ikhtilaf ka response", "decision style":"Faisla karne ka andaaz", "reflection style":"Tajurbe par ghour", "feedback response":"Feedback par response", "uncertainty response":"Ghair yaqeeniyat se deal karna", "interpersonal expectations":"Rishton se umeedein"};
const romanAnswerMap={
"I offer an alternative that feels manageable.":"Main manageable alternative offer karta/karti hoon.",
"I hesitate and find it difficult to say no.":"Mujhe hichkichahat hoti hai aur no kehna mushkil lagta hai.",
"I try hard to restore the original plan.":"Main original plan wapas lane ki koshish karta/karti hoon.",
"I adjust quickly and look for another route.":"Main jaldi adjust karke doosra raasta dekhta/dekhti hoon.",
"Keep busy until the feeling becomes manageable.":"Feeling manageable hone tak khud ko busy rakhta/rakhti hoon.",
"Take space and process it alone.":"Akele space le kar apni feelings process karta/karti hoon.",
"Pause and try to identify what I am feeling.":"Ruk kar samajhne ki koshish karta/karti hoon ke main kya feel kar raha/rahi hoon.",
"I focus on making sure everyone feels included.":"Main koshish karta/karti hoon ke sab included feel karein.",
"I contribute when the topic interests me.":"Topic mein interest ho to contribute karta/karti hoon.",
"Having time to calm down before talking.":"Baat karne se pehle calm hone ka waqt.",
"Feeling that my perspective was genuinely heard.":"Yeh ehsaas ke mera perspective waqai suna gaya.",
"Advice and perspectives from people I trust.":"Un logon ki advice aur perspectives jin par main trust karta/karti hoon.",
"A mix of these, depending on the situation.":"Situation ke mutabiq in sab ka mix.",
"My intuition and first impression.":"Meri intuition aur pehla impression.",
"How to move forward without dwelling on it.":"Is mein atke baghair aage kaise barhna hai.",
"What other people may have been thinking.":"Doosre log kya soch rahe honge.",
"I become defensive or want to withdraw.":"Main defensive ho jata/jati hoon ya distance leta/leti hoon.",
"I consider whether the feedback is useful.":"Main sochta/sochti hoon ke feedback useful hai ya nahi.",
"Waiting until I feel more certain.":"Jab tak zyada certainty feel na ho, wait karta/karti hoon.",
"Match their distance until communication is clearer.":"Communication clear hone tak unka distance match karta/karti hoon."
};
Object.assign(romanAnswerMap,{
"Main jaldi adjust karke doosra raasta dekhta/dekhti hoon.":"Main jaldi adjust karke doosra raasta dekhta/dekhti hoon.",
"Pehle unsettled feel hota hai, phir adapt karta/karti hoon.":"Pehle bechaini feel hoti hai, phir adapt karta/karti hoon.",
"Mujhe change samajhne ke liye waqt chahiye.":"Mujhe tabdeeli samajhne ke liye waqt chahiye.",
"Main original plan wapas lane ki koshish karta/karti hoon.":"Main original plan wapas lane ki koshish karta/karti hoon.",
"Facts aur careful comparison.":"Facts aur ehtiyaat se comparison.",
"Apni intuition aur first impression.":"Apni intuition aur pehla impression.",
"Trusted logon ki advice.":"Bharosemand logon ki advice.",
"Situation ke mutabiq in sab ka mix.":"Situation ke mutabiq in sab ka mix.",
"Feedback useful hai ya nahi, sochta/sochti hoon.":"Main dekhta/dekhti hoon ke feedback useful hai ya nahi.",
"Affect hota/hoti hoon magar aksar chup rehta/rehti hoon.":"Mujhe asar hota hai, magar aksar khamosh rehta/rehti hoon.",
"Samajhne ke liye questions poochta/poochti hoon.":"Samajhne ke liye sawal poochta/poochti hoon.",
"Defensive ho jata/jati hoon ya distance leta/leti hoon.":"Main defensive ho jata/jati hoon ya distance leta/leti hoon.",
"Kisi trusted person se baat karta/karti hoon.":"Kisi bharosemand shakhs se baat karta/karti hoon.",
"Naturally conversation guide karta/karti hoon.":"Main naturally conversation guide karta/karti hoon.",
"Pehle observe aur listen karta/karti hoon.":"Pehle observe aur listen karta/karti hoon.",
"Space de kar context ka wait karta/karti hoon.":"Space de kar situation clear hone ka wait karta/karti hoon.",
"Direct check-in karta/karti hoon.":"Main directly haal poochta/poochti hoon.",
"Sochta/sochti hoon ke shayad kuch change hua.":"Main sochta/sochti hoon ke shayad kuch badla hai.",
"Research aur step-by-step plan.":"Research aur step-by-step plan.",
"Chhota step le kar seekhna.":"Chhota step le kar seekhna.",
"Kisi ki guidance ya reassurance.":"Kisi ki guidance ya tasalli.",
"Jab tak certainty na ho, wait.":"Jab tak yaqeen na ho, wait.",
"Apni limits clearly explain karta/karti hoon.":"Apni limits clearly explain karta/karti hoon.",
"Inconvenient ho tab bhi agree kar leta/leti hoon.":"Mushkil ho tab bhi agree kar leta/leti hoon.",
"No kehna mushkil lagta hai.":"No kehna mushkil lagta hai.",
"Ek doosre ka perspective samajhna.":"Ek doosre ka perspective samajhna.",
"Issue jaldi resolve karna.":"Masla jaldi resolve karna.",
"Is experience ne mujhe kaise affect kiya.":"Is experience ka mujh par kya asar hua.",
"Jo seekha aur next time kya different karoon.":"Kya seekha aur agli baar kya different karoon."
});
const romanQuestionMap=[
"Jab plans achanak change hon, aap ka pehla response kya hota hai?",
"Important decision lete waqt aap sab se zyada kis cheez par rely karte hain?",
"Jab koi unexpected criticism de, aam tor par kya hota hai?",
"Jab aap emotionally overwhelmed hon, sab se pehle kya karte hain?",
"Group conversation mein aap ko kaunsa role natural lagta hai?",
"Jab close person kam response de, aap kya karte hain?",
"Unfamiliar challenge mein aage barhne ke liye kya help karta hai?",
"Jab koi aap se capacity se zyada maange, aap kaise respond karte hain?",
"Disagreement ke baad aap ke liye sab se important kya hota hai?",
"Difficult experience ko yaad karte hue aap kis cheez par focus karte hain?"
];
function localizedQuestion(text,index,language=lang){if(language!=="ur")return text;return romanQuestionMap[index]||text;}
function localizedAnswer(text,language=lang){if(language!=="ur"||!text)return text;const key=String(text).trim();if(romanAnswerMap[key])return romanAnswerMap[key];const normalized=key.toLowerCase();const match=Object.keys(romanAnswerMap).find(k=>k.toLowerCase()===normalized);return match?romanAnswerMap[match]:key;}
function localizedDimension(text,language=lang){return language==="ur"?(romanDimensionLabels[text]||text.replaceAll("_"," ")):text.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase())}
function renderReports(reports){
 const root=$("reportsList");root.replaceChildren();
 reports.forEach((report)=>{
  const card=el("article","admin-record");
  const head=el("div","record-head");
  head.append(el("strong","",report.status==="completed"?ta("completedLabel"):ta("inProgress")),el("span","",new Date(report.started_at).toLocaleString()));
  card.append(head);
  const meta=el("p","record-meta",ta("language")+": "+((report.language||"en")==="ur"?(lang==="ur"?"Roman Urdu":"Roman Urdu"):"English")+" · "+ta("consent")+": "+(report.consented_to_research?ta("yes"):ta("no")));
  card.append(meta);
  if(report.result){
   const recordLang=report.language==="ur"?"ur":"en";
   card.append(el("h4","",recordLang==="ur"?"Aap ka response snapshot":ta("snapshot")));
   card.append(el("p","",recordLang==="ur"?"Aap ke jawab is waqt ke self-reported response patterns ko reflect karte hain. Yeh fixed personality traits ya scientific score nahi hain.":(report.result.summary||"")));
   const dimensions=el("div","report-dimensions");
   Object.entries(report.result.dimension_scores||{}).forEach(([key,value])=>{
    const item=el("div","report-dimension");
    item.append(el("strong","",localizedDimension(key,recordLang)),el("span","",localizedAnswer(value?.response||"",recordLang)));
    dimensions.append(item);
   });
   card.append(dimensions);
   if(report.answers?.length){
    card.append(el("h4","",ta("submitted")));
    const list=el("ol","submitted-answers");
    report.answers.forEach(a=>{
     const q=a.assessment_questions||{};
     const answerIndex=(a.question_order||list.children.length+1)-1;
     const questionText=localizedQuestion(a.question_prompt||q.prompt||("Question "+(answerIndex+1)),answerIndex,recordLang);
     const answerText=a.answer_text||(typeof a.answer==="string"?a.answer:(a.answer?.value||""));
     list.append(el("li","",questionText+": "+(localizedAnswer(answerText,recordLang)||"Answer unavailable")));
    });
    card.append(list);
   }
  }else card.append(el("p","record-meta",ta("notCompleted")));
  root.append(card);
 });
}
function renderResearchInsights(reports){
 const root=$("researchInsights");root.replaceChildren();
 const eligible=reports.filter(r=>r.status==="completed"&&r.consented_to_research===true);
 const totals=new Map();
 eligible.forEach(report=>(report.answers||[]).forEach((answer,i)=>{
  const question=answer.question_prompt||answer.assessment_questions?.prompt||("Question "+(answer.question_order||i+1));
  const questionIndex=(answer.question_order||i+1)-1;
  const response=answer.answer_text||(typeof answer.answer==="string"?answer.answer:(answer.answer?.value||""));
  if(!response)return;
  if(!totals.has(question))totals.set(question,{index:questionIndex,counts:new Map()});
  const entry=totals.get(question);
  const counts=entry.counts;counts.set(response,(counts.get(response)||0)+1);
 }));
 if(!totals.size){root.append(el("p","record-meta",ta("noResearch")));return;}
 totals.forEach((entry,question)=>{
  const counts=entry.counts;
  const card=el("article","admin-record");
  card.append(el("strong","",localizedQuestion(question,entry.index,lang)));
  const total=[...counts.values()].reduce((sum,n)=>sum+n,0);
  card.append(el("p","record-meta",ta("responseCount")+": "+total));
  const list=el("ul","");
  [...counts.entries()].sort((a,b)=>b[1]-a[1]).forEach(([answer,count])=>{
   const li=el("li","",localizedAnswer(answer,lang)+" — "+count+" ("+Math.round(count/total*100)+"%)");
   list.append(li);
  });
  card.append(list);root.append(card);
 });
}
function renderStaff(staff){
 const root=$("staffList");root.replaceChildren();
 if(!staff.length){root.append(el("p","record-meta",ta("noStaff")));return;}
 staff.forEach(person=>{
  const row=el("div","staff-row");
  const info=el("div","");
  info.append(el("strong","",person.email),el("span","record-meta",person.is_active?ta("active"):ta("paused")));
  const toggle=el("button","ghost",person.is_active?ta("pause"):ta("reactivate"));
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
 button.disabled=true;message.textContent=lang==="ur"?"Consented aur de-identified research data tayyar ho raha hai…":"Preparing consented, de-identified research export…";
 try{
  const data=await adminApi({action:"admin_export_research"});
  const file=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(file),link=document.createElement("a");
  link.href=url;link.download="human-code-consented-research-"+new Date().toISOString().slice(0,10)+".json";
  document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
  message.textContent=ta("exportReady")+" "+data.count+" "+ta("exportSuffix");
 }catch(err){message.textContent=err.message||"Research export could not be prepared.";}
 finally{button.disabled=false;}
});

$("staffInviteForm").addEventListener("submit",async(e)=>{
 e.preventDefault();const email=$("staffEmail").value.trim();
 $("staffMessage").textContent=lang==="ur"?"Secure invitation bheji ja rahi hai…":"Sending secure invitation…";
 const button=$("staffInviteForm").querySelector("button");button.disabled=true;
 try{await adminApi({action:"admin_invite_staff",email});$("staffEmail").value="";$("staffMessage").textContent=ta("inviteSent")+" "+email+". "+ta("inviteReady");await loadAdminDashboard();}
 catch(err){$("staffMessage").textContent=err.message||"Invitation could not be sent.";}
 finally{button.disabled=false;}
});

$("adminLogout").addEventListener("click",async()=>{await authClient.auth.signOut();$("adminDashboard").classList.add("hidden");$("adminLogin").classList.remove("hidden");$("adminPassword").value="";});

function tr(key){return copy[lang][key]||copy.en[key]}
async function api(payload){const response=await fetch(API,{method:"POST",headers:{"Content-Type":"application/json","apikey":"sb_publishable_kL4IdLjQMb4vkJd8bQbOuQ_3Iz0NUHo","Authorization":"Bearer sb_publishable_kL4IdLjQMb4vkJd8bQbOuQ_3Iz0NUHo"},body:JSON.stringify(payload)});const data=await response.json();if(!response.ok)throw new Error(data.error||tr("failed"));return data}
function show(id){["intro","quiz","result"].forEach(x=>$(x).classList.toggle("hidden",x!==id))}
function setLanguage(){
 $("lang").textContent=lang==="en"?"English":"Roman Urdu";
 document.documentElement.lang=lang==="en"?"en":"ur";
 $("introCopy").textContent=tr("intro");$("consentCopy").textContent=tr("consent");$("disclaimer").textContent=tr("notice");
 $("heroEyebrow").textContent=lang==="en"?"BEHAVIOR • SELF-REFLECTION • AWARENESS":"BEHAVIOR • KHUD AAGAHI • SELF-REFLECTION";
 $("heroTitle").innerHTML=lang==="en"?"Understand patterns.<br><em>Discover perspectives.</em>":"Apne patterns samjhein.<br><em>Naye perspectives dekhein.</em>";
 $("chips").innerHTML=lang==="en"?"<span>10 questions</span><span>Free experience</span><span>About 3–5 minutes</span>":"<span>10 sawal</span><span>Free experience</span><span>Takreeban 3–5 minutes</span>";
 $("start").innerHTML=tr("begin")+" <span>→</span>";
 $("resultEyebrow").textContent=lang==="en"?"YOUR REFLECTION":"AAP KI REFLECTION";
 $("resultPromptsTitle").textContent=lang==="en"?"Reflection prompts":"Sochne ke liye sawalat";
 $("resultNotice").textContent=lang==="en"?"Your answers describe self-reported patterns in this moment. They are not a fixed personality label, clinical assessment, or scientific score.":"Aap ke jawab is waqt ke self-reported patterns dikhate hain. Yeh koi fixed personality label, clinical assessment ya scientific score nahi.";
 $("restart").textContent=lang==="en"?"Start again ↻":"Dobara shuru karein ↻";
 $("adminEyebrow").textContent=ta("private");$("adminTitle").textContent=ta("adminTitle");
 $("adminEmailLabel").textContent=ta("email");$("adminPasswordLabel").textContent=ta("password");$("adminPassword").placeholder=ta("passwordPlaceholder");
 $("adminSignIn").textContent=ta("signIn");$("forgotPassword").textContent=ta("forgot");
 $("recoveryEmailLabel").textContent=ta("accountEmail");$("sendReset").textContent=ta("sendReset");
 $("newPasswordLabel").textContent=ta("newPassword");$("confirmPasswordLabel").textContent=ta("confirmPassword");$("savePassword").textContent=ta("savePassword");
 $("accessTitle").textContent=ta("access");$("staffAccessTitle").textContent=ta("staffAccess");$("staffEmailLabel").textContent=ta("email");$("staffInviteButton").textContent=ta("sendInvite");
 $("researchExportTitle").textContent=ta("researchExport");$("researchExportNote").textContent=ta("exportNote");$("exportResearch").textContent=ta("exportButton");
 $("recordsTitle").textContent=ta("records");$("recordsNote").textContent=ta("privateView");$("researchInsightsTitle").textContent=ta("insightsTitle");$("researchInsightsNote").textContent=ta("insightsNote");$("refreshReports").textContent=ta("refresh");$("adminLogout").textContent=ta("signOut");
 if(!$("quiz").classList.contains("hidden"))renderQuestion();
 if(!$("adminDashboard").classList.contains("hidden"))loadAdminDashboard();
}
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
