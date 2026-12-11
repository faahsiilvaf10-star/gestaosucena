import{L as y,l as T,a as N,b as H,c as V,t as x,d as m,e as w,f as E,g as A,h as v,m as _,i as F,j as g,k as O,n as R,o as p}from"./index-4NuAkPdD.js";import{P as U}from"./PhotoEditor-qJdEetgt.js";import"./player-photo-BSd9yf9L.js";function C(a,e){return document.body.classList.add("auth-page"),a.innerHTML=`
    <main class="login-card">
      <a class="login-home" href="/"><img src="/assets/ui/logo/cafe-mania.png" alt="Café Mania" width="957" height="510"></a>
      <h1></h1>
      <div class="login-content"></div>
      <p class="login-error" role="alert" aria-live="polite"></p>
    </main>`,a.querySelector("h1").textContent=e,{content:a.querySelector(".login-content"),error:a.querySelector(".login-error")}}function h(a,e,n,o){if(a.innerHTML='<p class="login-status-title"></p><p class="login-subtitle"></p>',a.querySelector(".login-status-title").textContent=e,a.querySelector(".login-subtitle").textContent=n,o){const r=document.createElement("a");r.className="login-primary",r.href=o.href,r.textContent=o.label,a.append(r)}}async function ee(a,e,n){["/convite","/cadastro/confirmar","/lista/confirmar","/senha"].includes(e)&&window.addEventListener("hashchange",()=>{window.location.hash.length>1&&window.location.reload()});const o=Object.entries(y).find(([,r])=>r===e);if(o)return K(a,o[0]);if(e==="/convite")return G(a);if(e==="/cadastro/confirmar")return W(a);if(e==="/lista/confirmar")return B(a);if(e==="/senha")return Z(a);if(e==="/conta/discord")return j(a,n);if(e==="/conta")return n?J(a,n):window.location.replace("/?entrar")}async function j(a,e){document.title="Conectar Discord · Café Mania";const{content:n,error:o}=C(a,"Conectar Discord"),r=new URLSearchParams(location.search).get("resultado");if(r&&history.replaceState(null,"","/conta/discord"),!e){F(n,o,"/conta/discord");return}const l=new Map([["cancelado","A autorização foi cancelada."],["expirado","A autorização expirou. Tente conectar novamente."],["conflito","Uma das contas já tem um vínculo. Remova o vínculo existente antes de tentar novamente."],["indisponivel","Não foi possível conectar ao Discord. Tente novamente."]]),c=document.createElement("p");c.className="login-subtitle",c.textContent="Carregando…",n.append(c);const s=document.createElement("a");s.className="login-link",s.href="/conta",s.textContent="Voltar para Minha conta",n.append(s);try{const t=await m.discordStatus();if(c.textContent=t.linked?`Discord conectado: ${t.username}. Em alguns minutos o servidor da comunidade mostra seus cargos de jogador, de apoio e de Pioneiro do Alpha, e seu código de amizade pode ser consultado pelo comando /perfil.`:`Você está no Café Mania como ${e.displayName}. Ao conectar o Discord, você ganha no servidor da comunidade os cargos de jogador, do seu selo de apoio e de Pioneiro do Alpha, e permite que membros consultem seu código de amizade usando /perfil.`,o.textContent=l.get(r??"")??"",!t.linked&&!t.enabled){c.textContent="A conexão com o Discord está indisponível no momento.";return}const d=document.createElement("button");d.type="button",d.className=t.linked?"login-secondary":"login-primary",d.textContent=t.linked?"Desconectar Discord":"Autorizar no Discord",n.insertBefore(d,s),d.addEventListener("click",async()=>{d.disabled=!0,o.textContent="";try{if(t.linked)await m.unlinkDiscord(),await j(a,e);else{const{url:u}=await m.startDiscord();location.assign(u)}}catch(u){o.textContent=w(u),d.disabled=!1}})}catch(t){c.textContent="",o.textContent=w(t)}}async function B(a){const{content:e,error:n}=C(a,"Lista de espera"),o=x();e.innerHTML='<p class="login-subtitle">Confirmando…</p>';try{const{position:r}=await m.confirmWaitlist(o);h(e,"Vaga confirmada!",`Você é o número ${r} da fila. Avisaremos por email quando o seu convite sair.`,{href:"/",label:"Voltar ao início"})}catch(r){e.innerHTML="",n.textContent=w(r),h(e,"Não deu certo","Se o link venceu, entre na lista de novo para receber outro.",{href:"/",label:"Ir para a lista de espera"})}}async function G(a){const{content:e,error:n}=C(a,"Abra as portas do seu café");let o=x();e.innerHTML='<p class="login-subtitle">Conferindo o convite…</p>';let r;try{o.startsWith("r-")&&(o=(await m.claimReferral(o)).code),r=await m.checkInvite(o)}catch(t){n.textContent=w(t),h(e,"Convite indisponível","Peça um novo link a quem enviou o convite. Se você já tem conta, é só entrar.",{href:"/",label:"Ir para o início"});return}e.innerHTML=`
    <p class="login-subtitle">Crie a sua conta para abrir o seu café.</p>
    <form class="login-form">
      <label for="signup-email">Email</label>
      <input id="signup-email" name="email" type="email" autocomplete="username" maxlength="254" required>
      <label for="signup-name">Nome no jogo</label>
      <input id="signup-name" name="name" autocomplete="nickname" minlength="3" maxlength="24" required>
      <label for="signup-handle">Seu @ no Café Mania</label>
      <input id="signup-handle" name="handle" autocomplete="off" autocapitalize="none" spellcheck="false" pattern="[a-zA-Z][a-zA-Z0-9_]{2,23}" minlength="3" maxlength="24" placeholder="ex.: cafe_da_ana" aria-describedby="signup-handle-help" required>
      <small id="signup-handle-help">Único no jogo. Use de 3 a 24 letras, números ou _, começando com uma letra.</small>
      <label for="signup-password">Senha <span class="login-optional">(mínimo de 8 caracteres)</span></label>
      <input id="signup-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
      <label for="signup-confirm">Confirme a senha</label>
      <input id="signup-confirm" name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" required>
      <p class="login-status-note">Alpha: o progresso será apagado quando o beta chegar. Você fica com o selo de Fundador.</p>
      <label class="login-check"><input type="checkbox" name="terms" required> <span>Li e aceito os <a href="${y.termos}" target="_blank" rel="noopener">Termos de Uso</a>, a <a href="${y.privacidade}" target="_blank" rel="noopener">Política de Privacidade</a> e o <a href="${y.conduta}" target="_blank" rel="noopener">Código de Conduta</a>.</span></label>
      <button class="login-primary" type="submit">${r.email?"Criar conta e jogar":"Enviar confirmação"}</button>
    </form>`;const l=e.querySelector("#signup-email");l.value=r.email,l.readOnly=!!r.email,E(e),A(e.querySelector("#signup-password"));const c=e.querySelector("form"),s=document.createElement("div");s.setAttribute("aria-live","polite"),c.after(s),v(c,n,r.email?"Criando…":"Enviando…",async t=>{if("confirmationRequired"in await m.signup({code:o,email:p(t,"email"),name:p(t,"name"),handle:p(t,"handle"),password:p(t,"password"),passwordConfirm:p(t,"passwordConfirm"),terms:R(t,"terms")})){for(const S of["signup-password","signup-confirm"])e.querySelector(`#${S}`).value="";c.hidden=!0,h(s,"Confira seu e-mail",`Enviamos um link para ${l.value}. Abra-o e informe a senha que você escolheu. Confira também a pasta de spam.`);const u=document.createElement("button");u.type="button",u.className="login-secondary",u.textContent="Corrigir e-mail ou reenviar",u.addEventListener("click",()=>{s.replaceChildren(),c.hidden=!1,l.focus()}),s.append(u);return}D()})}function D(){try{localStorage.setItem("coffe-auth-change",String(Date.now()))}catch{}window.location.assign("/play")}function W(a){const{content:e,error:n}=C(a,"Confirme seu cadastro"),o=x();if(!o){h(e,"Link de confirmação indisponível","Abra o link que enviamos para seu e-mail.",{href:"/",label:"Ir para o início"});return}e.innerHTML=`
    <p class="login-subtitle">Informe a senha que você escolheu no cadastro para abrir seu café.</p>
    <form class="login-form">
      <label for="signup-confirmation-password">Senha</label>
      <input id="signup-confirmation-password" name="password" type="password" autocomplete="current-password" required>
      <button class="login-primary" type="submit">Confirmar e jogar</button>
    </form>`,E(e),v(e.querySelector("form"),n,"Confirmando…",async r=>{await m.confirmSignup(o,p(r,"password")),D()})}async function Z(a){const e=x(),{content:n,error:o}=C(a,e?"Nova senha":"Esqueci minha senha");if(e){n.innerHTML=`
      <p class="login-subtitle">Escolha a nova senha. Você sairá de todos os aparelhos.</p>
      <form class="login-form">
        <label for="reset-password">Nova senha <span class="login-optional">(mínimo de 8 caracteres)</span></label>
        <input id="reset-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
        <label for="reset-confirm">Confirme a nova senha</label>
        <input id="reset-confirm" name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" required>
        <button class="login-primary" type="submit">Trocar senha</button>
      </form>`,E(n),A(n.querySelector("#reset-password")),v(n.querySelector("form"),o,"Trocando…",async c=>{await m.resetPassword(e,p(c,"password"),p(c,"passwordConfirm")),h(n,"Senha trocada!","Agora é só entrar com a senha nova.",{href:"/?entrar",label:"Entrar"})});return}n.innerHTML=`
    <p class="login-subtitle">Informe o email da sua conta. Se ela existir, enviaremos um link para criar uma senha nova.</p>
    <form class="login-form">
      <label for="forgot-email">Email</label>
      <input id="forgot-email" name="email" type="email" autocomplete="username" required>
      <div class="login-turnstile"></div>
      <button class="login-primary" type="submit">Enviar link</button>
    </form>
    <a class="login-link" href="/?entrar">Voltar para a entrada</a>`;const r=n.querySelector("form"),l=T().then(c=>_(r.querySelector(".login-turnstile"),c.turnstileSiteKey));v(r,o,"Enviando…",async c=>{const s=await l;try{await m.forgotPassword(p(c,"email").trim(),s.token())}catch(t){throw s.reset(),t}h(n,"Confira o seu email","Se existir uma conta com esse email, o link chega em instantes. Ele vale por pouco tempo e funciona uma vez.",{href:"/?entrar",label:"Voltar para a entrada"})})}function J(a,e){document.body.classList.add("auth-page"),document.title="Minha conta · Café Mania";const n=e.created?new Date(e.created).toLocaleDateString("pt-BR"):"";a.innerHTML=`
    <div class="account">
      <div class="account-bar">
        <a href="/"><img src="/assets/ui/logo/cafe-mania.png" alt="Café Mania" width="957" height="510"></a>
        <a class="ui-btn small ondark" href="/">${g("back")}<span>Voltar</span></a>
      </div>
      <section class="account-profile">
        <div><h1></h1><p class="account-meta"></p></div>
        <a class="ui-btn" href="/play">${g("play")} Jogar</a>
      </section>
      <div class="account-layout">
        <nav class="account-nav" aria-label="Seções da conta">
          <a href="#perfil" aria-current="true">${g("user")}Perfil</a>
          <a href="#seguranca">${g("lock")}Senha e segurança</a>
          <a href="#dados">${g("down")}Meus dados</a>
          <a href="/conta/discord">Discord</a>
          <a href="#excluir" class="danger">${g("trash")}Excluir conta</a>
        </nav>
        <div class="account-panels">
          <section class="account-panel" id="perfil">
            <header><h2>Perfil</h2><p>Os dados que identificam você no jogo.</p></header>
            <form class="login-form account-name" data-form="name">
              <label for="account-name">Nome no jogo</label>
              <div class="account-actions">
                <input id="account-name" name="name" type="text" autocomplete="nickname" minlength="3" maxlength="24" required>
                <button class="login-primary" type="submit">Salvar nome</button>
              </div>
              <p class="grow">É o nome que aparece no seu card de vizinho e no seu chef. De 3 a 24 letras ou números.</p>
            </form>
            <div class="account-photo"><div><h3>Foto de perfil</h3><p>É a foto que os seus vizinhos veem na barra de vizinhos e nas listas do jogo.</p></div></div>
            <dl class="account-kv"></dl>
          </section>
          <section class="account-panel" id="seguranca">
            <header><h2>Senha e segurança</h2><p>Trocar a senha desconecta os outros aparelhos.</p></header>
            <form class="login-form" data-form="password">
              <div class="account-grid">
                <div class="span"><label for="account-current">Senha atual</label>
                  <input id="account-current" name="current" type="password" autocomplete="current-password" required></div>
                <div><label for="account-new">Nova senha</label>
                  <input id="account-new" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
                <div><label for="account-confirm">Confirme a nova senha</label>
                  <input id="account-confirm" name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" required></div>
              </div>
              <div class="account-actions"><button class="login-primary" type="submit">Trocar senha</button><span class="grow">Esqueceu a atual? Use “Esqueci minha senha” na entrada.</span></div>
            </form>
            <hr class="account-sep">
            <div class="account-actions"><span class="grow"><b>Aparelhos conectados</b><br>Sair de todos encerra o jogo aberto em qualquer lugar.</span>
              <button class="login-secondary" type="button" data-action="logout-all">${g("devices")} Sair de todos os aparelhos</button></div>
          </section>
          <section class="account-panel" id="dados">
            <header><h2>Meus dados</h2><p>Uma cópia de tudo o que o jogo guarda sobre você.</p></header>
            <div class="account-actions"><span class="grow">Arquivo com a conta, o café, o inventário e o progresso.</span>
              <a class="login-secondary" href="/api/coffe/account/export" download>${g("down")} Baixar meus dados</a></div>
          </section>
          <section class="account-panel danger" id="excluir">
            <details>
              <summary><header><h2>Excluir conta</h2><p>Apaga a conta, o café e todo o progresso. Não dá para desfazer.</p></header><span class="toggle-label">Abrir</span></summary>
              <form class="login-form" data-form="delete">
                <label for="account-delete-password">Senha</label>
                <input id="account-delete-password" name="password" type="password" autocomplete="current-password" required>
                <label class="login-check"><input type="checkbox" name="confirm" required> <span>Entendo que tudo será apagado.</span></label>
                <div class="account-actions"><button class="login-danger" type="submit">Excluir minha conta</button></div>
              </form>
            </details>
          </section>
        </div>
      </div>
      <div class="account-toast"><p class="login-error" role="alert" aria-live="polite"></p></div>
    </div>`;const o=a.querySelector(".login-error"),r=a.querySelector(".account");a.querySelector("h1").textContent=e.displayName;const l=a.querySelector(".account-meta");if(l.textContent=[e.handle?"@"+e.handle:"",e.email].filter(Boolean).join(" · "),e.role&&e.role!=="player"){const i=document.createElement("span");i.className="ui-pill",i.textContent=e.role==="admin"?"Admin":"Tester",l.append(i)}const c=new U({playerId:e.playerId,version:e.photo,buttons:{primary:"login-primary",secondary:"login-secondary",danger:"login-danger"},onChange:i=>{e.photo=i||void 0}});a.querySelector(".account-photo").append(c.element);const s=a.querySelector(".account-kv"),t=[["Nome",e.displayName],["Email",e.email]];e.handle&&t.splice(1,0,["@ de jogador","@"+e.handle]),n&&t.push(["Conta criada em",n]),e.wave&&t.push(["Alpha","Fundador · onda "+e.wave]);for(const[i,f]of t){const b=document.createElement("dt");b.textContent=i;const q=document.createElement("dd");q.textContent=f,s.append(b,q)}const d=a.querySelector("#account-name");d.value=e.displayName;const u=a.querySelector('[data-form="name"]');v(u,o,"Salvando…",async i=>{const{displayName:f}=await m.changeName(p(i,"name"));e.displayName=f,d.value=f,a.querySelector("h1").textContent=f,s.querySelector("dd").textContent=f,o.classList.add("ok"),o.textContent="Nome atualizado."}),u.addEventListener("input",()=>{o.classList.remove("ok")}),E(r),A(a.querySelector("#account-new"));const S=[...a.querySelectorAll('.account-nav a[href^="#"]')],$=S.map(i=>a.querySelector(i.hash)),P=i=>S.forEach(f=>f.setAttribute("aria-current",String(f.hash==="#"+i))),I=new IntersectionObserver(i=>{const f=i.filter(b=>b.isIntersecting).sort((b,q)=>b.boundingClientRect.top-q.boundingClientRect.top)[0];f&&P(f.target.id)},{rootMargin:"-20% 0px -60% 0px"});$.forEach(i=>I.observe(i)),a.querySelector('a[href="#excluir"]').addEventListener("click",()=>{a.querySelector("#excluir details").open=!0});const M=a.querySelector("#excluir details"),z=a.querySelector(".toggle-label");M.addEventListener("toggle",()=>{z.textContent=M.open?"Fechar":"Abrir"});const k=a.querySelector('[data-form="password"]');v(k,o,"Trocando…",async i=>{await m.changePassword(p(i,"current"),p(i,"password"),p(i,"passwordConfirm")),k.reset(),o.classList.add("ok"),o.textContent="Senha trocada. Os outros aparelhos foram desconectados."}),k.addEventListener("input",()=>{o.classList.remove("ok")});const L=a.querySelector('[data-action="logout-all"]');L.addEventListener("click",async()=>{L.disabled=!0;try{await O(),window.location.assign("/?entrar")}catch(i){o.textContent=w(i),L.disabled=!1}}),v(a.querySelector('[data-form="delete"]'),o,"Excluindo…",async i=>{await m.deleteAccount(p(i,"password"));try{localStorage.setItem("coffe-auth-change",String(Date.now()))}catch{}a.innerHTML='<main class="login-card"><div class="login-content"></div><p class="login-error" role="alert"></p></main>',h(a.querySelector(".login-content"),"Conta excluída","Obrigado por ter jogado. Se quiser voltar, a lista de espera continua aberta.",{href:"/",label:"Ir para o início"})})}async function K(a,e){document.body.classList.add("auth-page");const n=N[e],r=(await T()).contactEmail||"o email de contato publicado nesta página antes da abertura";a.innerHTML=`
    <main class="legal-card">
      <a class="login-home" href="/"><img src="/assets/ui/logo/cafe-mania.png" alt="Café Mania" width="957" height="510"></a>
      <nav class="legal-nav" aria-label="Documentos"></nav>
      <h1></h1>
      <p class="legal-version"></p>
      <p class="legal-intro"></p>
    </main>`;const l=a.querySelector(".legal-card"),c=l.querySelector(".legal-nav");for(const[s,t]of Object.entries(y)){const d=document.createElement("a");d.href=t,d.textContent=N[s].title,s===e&&d.setAttribute("aria-current","page"),c.append(d)}l.querySelector("h1").textContent=n.title,l.querySelector(".legal-version").textContent=`Versão de ${H.split("-").reverse().join("/")}`,l.querySelector(".legal-intro").textContent=n.intro;for(const s of n.sections){const t=document.createElement("h2");t.textContent=s.title,l.append(t);for(const d of s.paragraphs){const u=document.createElement("p");u.textContent=d.replaceAll("{contato}",r),l.append(u)}}document.title=`${n.title} · Café Mania`,a.append(V())}export{ee as renderAccessPage};
