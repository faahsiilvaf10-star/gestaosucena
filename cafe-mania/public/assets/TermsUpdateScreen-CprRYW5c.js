import{p as c,L as r,b as d,q as m,d as u,e as p}from"./index-4NuAkPdD.js";async function b(e){c(),document.body.classList.add("auth-page"),e.innerHTML=`
    <main class="login-card terms-update" aria-labelledby="terms-update-title">
      <a class="login-home" href="/"><img src="/assets/ui/logo/cafe-mania.png" alt="Café Mania" width="957" height="510"></a>
      <h1 id="terms-update-title">Atualizamos nossos termos</h1>
      <div class="login-content">
        <p class="login-subtitle">Versão de ${d.split("-").reverse().join("/")}. O que mudou:</p>
        <ul class="terms-update-list"></ul>
        <form class="login-form">
          <label class="login-check"><input type="checkbox" name="terms" required> <span>Li e aceito os <a href="${r.termos}" target="_blank" rel="noopener">Termos de Uso</a>, a <a href="${r.privacidade}" target="_blank" rel="noopener">Política de Privacidade</a> e o <a href="${r.conduta}" target="_blank" rel="noopener">Código de Conduta</a>.</span></label>
          <button class="login-primary" type="submit">Aceitar e jogar</button>
        </form>
        <a class="login-link" href="/conta">Não concordo: ir para Minha conta</a>
      </div>
      <p class="login-error" role="alert" aria-live="polite"></p>
    </main>`;const i=e.querySelector(".terms-update-list");for(const o of m){const a=document.createElement("li");a.textContent=o,i.append(a)}const s=e.querySelector("form"),t=s.querySelector("button"),n=e.querySelector(".login-error");await new Promise(o=>{s.onsubmit=a=>{a.preventDefault(),!t.disabled&&(t.disabled=!0,t.textContent="Registrando…",n.textContent="",u.acceptTerms().then(()=>o(),l=>{n.textContent=p(l),t.disabled=!1,t.textContent="Aceitar e jogar"}))}}),e.replaceChildren(),document.body.classList.remove("auth-page")}export{b as showTermsUpdate};
