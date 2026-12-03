// Home do CLIENTE (dono do negócio) — "cockpit" orientado a tarefas.
// Usada pela app.html:
//  - Desktop: cockpit completo (banner da consultoria, envio de nota, fila de
//    conciliação, extrato recente e painel de saúde do negócio), nas cores do Oliver.
//  - Celular: faixa compacta e dinâmica acima dos atalhos de navegação.
//
// IMPORTANTE: este layout segue o mockup do "cockpit", mas mantém TODAS as funções
// já criadas no Oliver (envio de nota -> pré-lançamento, conciliação, fluxo de caixa,
// itens para resolver). Nada de dado inventado: os números vêm do Firestore do cliente.
import { collection, getDocs, getDoc, addDoc, updateDoc, deleteDoc, doc, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (v) => { const n = parseFloat(String(v).replace(",", ".")); return isNaN(n) ? 0 : n; };
// Data LOCAL (evita o bug de fuso do toISOString, que à noite joga para o dia seguinte)
const ymdLocal = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
// Painel/modal de cobrança do cliente: dormente até esta data (liga na virada do mês).
const COBRANCA_ATIVA_EM = "2026-12-01";
// Chave Pix da consultoria para pagamento (CNPJ).
const PIX_CHAVE_FMT = "60.283.337/0001-85";
const PIX_CHAVE = "60283337000185";
const mesAnterior = (mes) => { const [a, m] = mes.split("-").map(Number); const d = new Date(a, m - 2, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };

// WhatsApp da consultoria (usa o telefone do branding; cai no suporte do Oliver se não houver)
function waLink(tel, msg) {
    let dig = String(tel || "").replace(/\D/g, "");
    if (dig.length < 10) dig = "5551989286351";
    else if (dig.length <= 11) dig = "55" + dig;
    return "https://wa.me/" + dig + "?text=" + encodeURIComponent(msg);
}

// Lê um arquivo como dataURL (usado para PDF).
function lerDataURL(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = (e) => resolve(e.target.result);
        r.onerror = reject; r.readAsDataURL(file);
    });
}

// Comprime a foto da nota para caber no limite do Firestore (base64).
function comprimirImagem(file, maxLado = 1200, qualidade = 0.65) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let { width, height } = img;
                if (width > height && width > maxLado) { height = height * maxLado / width; width = maxLado; }
                else if (height > maxLado) { width = width * maxLado / height; height = maxLado; }
                const canvas = document.createElement("canvas");
                canvas.width = width; canvas.height = height;
                canvas.getContext("2d").drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL("image/jpeg", qualidade));
            };
            img.onerror = reject; img.src = e.target.result;
        };
        reader.onerror = reject; reader.readAsDataURL(file);
    });
}

// Menu completo do app mobile (espelha a sidebar do desktop; mesma regra de permissão)
const MENU = [
    { href: "dashboard.html", label: "Dashboard", icon: "fa-chart-pie", key: "relatorios", padrao: false, sec: "Gestão" },
    { href: "meus_clientes.html", label: "Meus Clientes", icon: "fa-user-group", consultoria: true, sec: "Gestão" },
    { href: "crm.html", label: "CRM", icon: "fa-handshake", key: "relatorios", padrao: false, sec: "Gestão" },
    { href: "mensagens.html", label: "Mensagens", icon: "fa-comments", consultoria: true, sec: "Gestão" },
    { href: "recados.html", label: "Recados dos clientes", icon: "fa-comment-dots", consultoria: true, sec: "Gestão" },
    { href: "prospeccao.html", label: "Prospecção", icon: "fa-map-location-dot", consultoria: true, sec: "Gestão" },
    { href: "agenda.html", label: "Agenda", icon: "fa-calendar-days", key: "relatorios", padrao: false, sec: "Gestão" },
    { href: "organizacoes.html", label: "Organizações", icon: "fa-sitemap", orgLink: true, sec: "Gestão" },
    { href: "rotinas.html", label: "Rotinas de Gestão", icon: "fa-clipboard-check", orgLink: true, sec: "Gestão" },
    { href: "itens_resolver.html", label: "Correções", icon: "fa-list-check", key: "itensResolver", padrao: true, sec: "Gestão" },
    { href: "indicadores.html", label: "Meus Indicadores", icon: "fa-gauge-high", clienteOnly: true, sec: "Gestão" },
    { href: "fluxo_caixa.html", label: "Fluxo de Caixa", icon: "fa-chart-line", key: "fluxoCaixa", padrao: true, sec: "Financeiro & Caixa" },
    { href: "pagamentos.html", label: "Pagamentos (clientes)", icon: "fa-file-invoice-dollar", consultoria: true, sec: "Financeiro & Caixa" },
    { href: "notas.html", label: "Notas & Comprovantes", icon: "fa-receipt", key: "notasFiscais", padrao: false, sec: "Financeiro & Caixa" },
    { href: "fechamento.html", label: "Fechamento de Caixa", icon: "fa-cash-register", key: "fechamentoCaixa", padrao: false, sec: "Financeiro & Caixa" },
    { href: "calculo_margem.html", label: "Margens & CMV", icon: "fa-calculator", key: "calculoMargem", padrao: false, sec: "Financeiro & Caixa" },
    { href: "cvl.html", label: "Margem Completo", icon: "fa-chart-column", key: "cvlCompleto", padrao: false, sec: "Financeiro & Caixa" },
    { href: "produtos.html", label: "Produtos / Serviços", icon: "fa-box", key: "produtos", padrao: true, sec: "Financeiro & Caixa" },
    { href: "vendas.html", label: "Vendas", icon: "fa-arrow-trend-up", key: "vendas", padrao: true, sec: "Financeiro & Caixa" },
    { href: "relatorios.html", label: "Escrever Relatórios", icon: "fa-pen-to-square", key: "relatorios", padrao: false, sec: "Relatórios" },
    { href: "relatorios_view.html", label: "Relatórios & DRE", icon: "fa-file-invoice", key: "relatoriosHistorico", padrao: true, sec: "Relatórios" },
    { href: "relatorio_semanal.html", label: "Relatório de Vendas", icon: "fa-calendar-week", vendasRel: true, sec: "Relatórios" },
    { href: "notas_recebidas.html", label: "Notas Recebidas", icon: "fa-inbox", key: "relatorios", padrao: false, sec: "Relatórios" },
    { href: "admin.html", label: "Painel Master", icon: "fa-shield-halved", master: true, sec: "Sistema" },
    { href: "empresas.html", label: "Empresas", icon: "fa-building", master: true, sec: "Sistema" },
    { href: "perfil.html", label: "Perfil", icon: "fa-user", always: true, sec: "Sistema" },
    { href: "configuracoes.html", label: "Configurações", icon: "fa-gear", always: true, sec: "Sistema" }
];
const MENU_SECOES = ["Gestão", "Financeiro & Caixa", "Relatórios", "Sistema"];
function podeVerMenu(l, p) {
    if (l.always) return true;
    if (l.master) return !!p.master;
    if (l.orgLink) return !!(p.master || (p.func && p.func.relatorios) || p.org);
    if (l.consultoria) return !!(p.master || (p.func && p.func.relatorios));
    if (l.vendasRel) return !!(p.master || (p.func && (p.func.relatorios || p.func.fechamentoCaixa)));
    if (l.clienteOnly) return !(p.master || (p.func && p.func.relatorios));
    if (l.key) return p.master || ((l.key in (p.func || {})) ? p.func[l.key] : l.padrao);
    return true;
}

// ---- CRM (Modo Campo do consultor) ----
const META_VISITAS = 6;
const ESTAGIOS_CAMPO = ["1. Prospecção", "2. 1ª Visita", "3. Proposta", "4. Negociação", "5. Fechado", "6. Perdido"];
const tipoCadastroDe = (c) => c.tipo_cadastro || (c.usuarioUid ? "Cliente" : "Lead");
const brDate = (s) => (s || "").slice(0, 10).split("-").reverse().join("/");
function semanaLocal() {
    const h = new Date(); const dia = (h.getDay() + 6) % 7; const seg = new Date(h); seg.setDate(h.getDate() - dia); seg.setHours(0, 0, 0, 0);
    const dom = new Date(seg); dom.setDate(seg.getDate() + 6);
    return [ymdLocal(seg), ymdLocal(dom)];
}

// Régua de cobrança (Modo Campo lê a config; edição fica no desktop)
const REGUA_PADRAO = { ativa: true, dias: [10, 5, 2, 0], mensagem: "Olá {cliente}! 😊 Passando para lembrar do seu boleto de {valor}, com vencimento em {vencimento} ({quando}). Qualquer dúvida, estou à disposição!" };
function diasAteVenc(venc) {
    if (!venc) return null;
    const a = new Date(venc.slice(0, 10) + "T00:00:00"); const b = new Date(ymdLocal() + "T00:00:00");
    return Math.round((a - b) / 86400000);
}
function quandoTxt(d) {
    if (d == null) return "";
    if (d > 0) return "daqui a " + d + (d > 1 ? " dias" : " dia");
    if (d === 0) return "hoje";
    return "que venceu há " + (-d) + (-d > 1 ? " dias" : " dia");
}
function msgCobr(c, cfg) {
    return (cfg && cfg.mensagem || REGUA_PADRAO.mensagem)
        .replace(/{cliente}/g, c.clienteNome || "").replace(/{valor}/g, brl(c.valor))
        .replace(/{vencimento}/g, brDate(c.vencimento)).replace(/{quando}/g, quandoTxt(diasAteVenc(c.vencimento)));
}
function waTel(tel, msg) {
    let dig = String(tel || "").replace(/\D/g, "");
    if (dig.length < 10) return "";
    if (dig.length <= 11) dig = "55" + dig;
    return "https://wa.me/" + dig + (msg ? "?text=" + encodeURIComponent(msg) : "");
}

// renderHomeCliente({ db, uid, empresaId, orgId, func, mount, isDesktop, nome, consultoriaNome, consultoriaTel, inicialTab, souConsultoria, isAdmin })
export async function renderHomeCliente(opts) {
    const { db, uid, empresaId, func, mount, isDesktop } = opts;
    const nome = opts.nome || (localStorage.getItem("oliverNome") || "");
    const consultoriaNome = opts.consultoriaNome || "";
    const consultoriaTel = opts.consultoriaTel || "";
    const orientacao = (opts.orientacao && opts.orientacao.texto) ? opts.orientacao : null;
    // Enviar nota é parte central do cockpit: liberado para todo cliente vinculado a uma consultoria.
    const temNotas = !!empresaId;
    const temMargem = !!(func && func.calculoMargem);
    let fotoPronta = "";      // dataURL da foto comprimida ou do PDF
    let arquivoTipo = "image"; // "image" | "pdf"
    let notaOCR = { dataEmissao: "", categoria: "", essencial: null, cnpj: "", resumoItens: "" }; // leitura automática

    // Modo Campo (consultor no celular): mostra cockpit comercial/operacional em vez da captura de notas.
    const ehConsultor = !!opts.souConsultoria && !!empresaId && !isDesktop;
    let campoData = null;
    let notifs = []; // central do sino (usuarios/{uid}/notificacoes)
    let cobrancasCli = []; // faturas do cliente com a consultoria (empresas/{id}/cobrancas, clienteId == uid)

    async function carregarNotifs() {
        try {
            const s = await getDocs(query(collection(db, "usuarios", uid, "notificacoes"), orderBy("criadoEm", "desc"), limit(30)));
            return s.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch (e) { console.error("notificacoes:", e); return []; }
    }

    // Faturas em aberto do cliente (cobrança da consultoria ligada a ele por clienteId).
    async function carregarCobrancasCliente() {
        if (opts.souConsultoria) return [];
        if (ymdLocal() < COBRANCA_ATIVA_EM) return []; // só entra na virada do mês
        let empId = empresaId, orgId = opts.orgId || "";
        try {
            // Cliente de organização pode não ter empresaId: resolve pela org (empresaId da consultoria).
            if (!empId && orgId) { const o = await getDoc(doc(db, "organizacoes", orgId)); if (o.exists()) empId = o.data().empresaId || ""; }
            if (!empId) return [];
            const consultas = [getDocs(query(collection(db, "empresas", empId, "cobrancas"), where("clienteId", "==", uid)))];
            if (orgId) consultas.push(getDocs(query(collection(db, "empresas", empId, "cobrancas"), where("orgId", "==", orgId))));
            const snaps = await Promise.all(consultas);
            const mapa = {};
            snaps.forEach((s) => s.docs.forEach((d) => { mapa[d.id] = { id: d.id, ...d.data() }; }));
            return Object.values(mapa).filter((c) => c.status !== "pago");
        } catch (e) { console.error("cobrancas cliente:", e); return []; }
    }

    // Carrega o CRM da empresa para o Modo Campo (reusa crm_contatos / crm_compromissos / crm_pendencias).
    async function carregarCampo() {
        let contatos = [], comps = [], pend = [], cobr = [], cfg = { ...REGUA_PADRAO }, orgs = [];
        const [sc, sco, sp, scb, scfg, sog] = await Promise.all([
            getDocs(collection(db, "empresas", empresaId, "crm_contatos")),
            opts.isAdmin ? getDocs(collection(db, "empresas", empresaId, "crm_compromissos"))
                : getDocs(query(collection(db, "empresas", empresaId, "crm_compromissos"), where("funcionarioUid", "==", uid))),
            getDocs(collection(db, "empresas", empresaId, "crm_pendencias")),
            getDocs(collection(db, "empresas", empresaId, "cobrancas")),
            getDoc(doc(db, "empresas", empresaId, "config", "regua")).catch(() => null),
            getDocs(query(collection(db, "organizacoes"), where("empresaId", "==", empresaId))).catch(() => null)
        ]);
        if (sog) orgs = sog.docs.map((d) => ({ id: d.id, nome: d.data().nome || "" }));
        contatos = sc.docs.map((d) => ({ id: d.id, ...d.data() }));
        comps = sco.docs.map((d) => ({ id: d.id, ...d.data() }));
        pend = sp.docs.map((d) => ({ id: d.id, ...d.data() }));
        cobr = scb.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (scfg && scfg.exists()) cfg = { ...REGUA_PADRAO, ...scfg.data() };

        const hoje = ymdLocal();
        const [ini, fim] = semanaLocal();
        const leads = contatos.filter((c) => tipoCadastroDe(c) === "Lead");
        const visitas = comps.filter((c) => c.tipo === "visita" && c.data && c.data.slice(0, 10) >= ini && c.data.slice(0, 10) <= fim).length;
        const followAtrasados = leads.filter((c) => c.proximo_contato && c.proximo_contato < hoje)
            .sort((a, b) => (a.proximo_contato || "").localeCompare(b.proximo_contato || ""));
        const pendVenc = pend.filter((p) => p.status !== "feito" && p.prazo && p.prazo < hoje)
            .sort((a, b) => (a.prazo || "").localeCompare(b.prazo || ""));
        const compsHoje = comps.filter((c) => c.status !== "concluido" && c.data && c.data.slice(0, 10) === hoje)
            .sort((a, b) => (a.data || "").localeCompare(b.data || ""));

        const fila = [];
        pendVenc.forEach((p) => fila.push({
            id: p.id, kind: "pend", tag: "Atrasado", tagCls: "bg-rose-100 text-rose-700", atrasado: true,
            cliente: p.contatoNome || p.clienteNome || "—", titulo: p.titulo || p.descricao || "A fazer",
            resp: p.responsavel || p.funcionarioNome || "", when: "Venceu " + brDate(p.prazo)
        }));
        compsHoje.forEach((c) => fila.push({
            id: c.id, kind: "comp", tag: c.tipo === "visita" ? "Visita" : "Hoje",
            tagCls: c.tipo === "visita" ? "bg-indigo-100 text-indigo-700" : "bg-orange-100 text-orange-700", atrasado: false,
            cliente: c.contatoNome || "—", titulo: c.titulo || "Compromisso",
            resp: c.funcionarioNome || c.responsavel || "", when: (c.data || "").slice(11, 16) || "Hoje"
        }));
        followAtrasados.forEach((c) => fila.push({
            id: c.id, kind: "follow", tag: "Follow-up", tagCls: "bg-amber-100 text-amber-700", atrasado: true,
            cliente: c.nome || "—", titulo: "Retomar contato (" + (c.estagio_funil || "Prospecção").replace(/^\d+\.\s/, "") + ")",
            resp: c.responsavel || "", when: "Previsto " + brDate(c.proximo_contato)
        }));

        // Cobranças em aberto (não pagas), vencidas primeiro
        const cobrAbertas = cobr.filter((c) => c.status !== "pago")
            .sort((a, b) => (a.vencimento || "").localeCompare(b.vencimento || ""));
        const aReceber = cobrAbertas.reduce((s, c) => s + Number(c.valor || 0), 0);

        const respSet = [...new Set(contatos.map((c) => c.responsavel).filter(Boolean))];
        const clientes = contatos.filter((c) => c.nome).map((c) => ({ nome: c.nome, tel: c.telefone || "", id: c.usuarioUid || c.id || "" }));
        return { visitas, meta: META_VISITAS, pendVenc: pendVenc.length, follow: followAtrasados.length, fila, responsaveis: respSet, clientes, orgs, cobr: cobrAbertas, aReceber, hoje, cfg };
    }

    // ---------- Dados do Fluxo de Caixa do próprio cliente ----------
    async function carregarDados() {
        const movs = [];
        try {
            const s = await getDocs(collection(db, "usuarios", uid, "fluxo_caixa"));
            s.forEach((d) => movs.push({ id: d.id, ...d.data() }));
        } catch (e) { console.error("home cliente: fluxo_caixa", e); }

        const hoje = ymdLocal();
        const em7 = ymdLocal(new Date(Date.now() + 7 * 86400000));
        const mes = hoje.slice(0, 7);
        const mesAnt = mesAnterior(mes);

        let entTot = 0, saiTot = 0, entMes = 0, saiMes = 0, entAnt = 0, saiAnt = 0;
        let aPagarTotal = 0, aPagarSemana = 0, vencemHoje = 0, vencidas = 0;
        const preLanc = [], realizados = [];

        movs.forEach((m) => {
            const v = num(m.valor);
            if (m.status === "pre_lancamento") { preLanc.push(m); return; }
            if (m.status === "a_pagar") {
                aPagarTotal += v;
                if (m.vencimento) {
                    if (m.vencimento < hoje) vencidas++;
                    if (m.vencimento === hoje) vencemHoje++;
                    if (m.vencimento <= em7) aPagarSemana += v;
                } else { aPagarSemana += v; }
                return;
            }
            realizados.push(m);
            if (m.tipo === "entrada") entTot += v; else saiTot += v;
            const md = (m.data || "").slice(0, 7);
            if (md === mes) { if (m.tipo === "entrada") entMes += v; else saiMes += v; }
            else if (md === mesAnt) { if (m.tipo === "entrada") entAnt += v; else saiAnt += v; }
        });

        const saldoMes = entMes - saiMes, saldoAnt = entAnt - saiAnt;
        realizados.sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.criadoEm || "").localeCompare(a.criadoEm || ""));
        preLanc.sort((a, b) => (b.criadoEm || "").localeCompare(a.criadoEm || ""));
        const itensPend = parseInt(localStorage.getItem("oliverItensPendentes") || "0", 10) || 0;

        return {
            saldoAtual: entTot - saiTot, entMes, saiMes, saldoMes,
            trend: saldoAnt !== 0 ? ((saldoMes - saldoAnt) / Math.abs(saldoAnt)) * 100 : null,
            aPagarTotal, aPagarSemana, vencemHoje, vencidas,
            preLanc, extrato: realizados.slice(0, 8), itensPend
        };
    }

    // ---------- Cartão de conciliação (editável; mesmos data-attrs nos 2 layouts) ----------
    function cartaoPreLanc(m) {
        const venc = m.vencimento || ymdLocal();
        return `<div class="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 hover:border-orange-300 transition-all" data-pre="${m.id}">
            <div class="flex items-start gap-3">
                <div class="w-10 h-10 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0 mt-0.5"><i class="fa-solid fa-receipt"></i></div>
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        <input data-f="descricao" value="${esc(m.descricao || "")}" placeholder="Fornecedor / descrição" class="font-bold text-sm text-slate-800 bg-transparent border-0 border-b border-transparent hover:border-slate-200 focus:border-orange-400 outline-none px-0 py-0.5 flex-1 min-w-[140px]">
                        <span class="bg-amber-100 text-amber-800 text-[9px] font-bold px-2 py-0.5 rounded-full">Nota enviada</span>
                    </div>
                    <div class="grid grid-cols-3 gap-2 mt-2">
                        <div><label class="text-[10px] text-slate-400">Valor R$</label><input data-f="valor" type="number" step="0.01" value="${m.valor ? num(m.valor) : ""}" class="w-full p-1.5 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-orange-300"></div>
                        <div><label class="text-[10px] text-slate-400">Vencimento</label><input data-f="vencimento" type="date" value="${venc}" class="w-full p-1.5 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-orange-300"></div>
                        <div><label class="text-[10px] text-slate-400">Categoria</label><input data-f="categoria" list="cats-pre" value="${esc(m.categoria || "Fornecedor")}" class="w-full p-1.5 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-orange-300"></div>
                    </div>
                </div>
            </div>
            <div class="flex items-center justify-end gap-2 mt-3">
                <button data-a="descartar" class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-rose-600 text-xs font-semibold"><i class="fa-solid fa-trash"></i></button>
                <button data-a="confirmar" class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm flex items-center gap-1"><i class="fa-solid fa-check"></i><span>Confirmar no caixa</span></button>
            </div>
        </div>`;
    }

    const datalist = `<datalist id="cats-pre"><option>Fornecedor</option><option>Aluguel</option><option>Salários</option><option>Impostos</option><option>Energia/Água</option><option>Serviços</option><option>Outros</option></datalist>`;

    // Caixa "Fale com a consultoria" (só para o cliente vinculado a uma empresa).
    function recadoBoxHtml() {
        if (opts.souConsultoria || !empresaId) return "";
        return `
        <div class="bg-white rounded-3xl p-4 border border-orange-200/80 shadow-sm">
            <div class="flex items-center gap-2">
                <div class="w-9 h-9 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0"><i class="fa-solid fa-comment-dots"></i></div>
                <div><h2 class="text-sm font-extrabold text-slate-800 leading-tight">Fale com a consultoria</h2>
                <p class="text-[11px] text-slate-400">Conte como foi o dia, dúvidas ou o que deseja para o negócio.</p></div>
            </div>
            <textarea data-el="recado-txt" rows="2" placeholder="Escreva aqui…" class="w-full mt-2.5 p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 resize-none"></textarea>
            <button data-el="recado-enviar" class="w-full mt-2 bg-orange-500 hover:bg-orange-600 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2"><i class="fa-solid fa-paper-plane"></i>Enviar à consultoria</button>
            <p data-el="recado-status" class="text-[11px] text-center text-slate-500 mt-1.5"></p>
        </div>`;
    }

    // Painel de cobrança do cliente: só aparece quando ele tem fatura VENCIDA com a consultoria.
    function painelCobrancaHtml() {
        if (opts.souConsultoria || !cobrancasCli.length) return "";
        const hoje = ymdLocal();
        const vencidas = cobrancasCli.filter((c) => c.vencimento && c.vencimento < hoje);
        if (!vencidas.length) return "";
        const total = cobrancasCli.reduce((s, c) => s + Number(c.valor || 0), 0);
        const ordenadas = cobrancasCli.slice().sort((a, b) => (a.vencimento || "").localeCompare(b.vencimento || ""));
        const linkPag = (cobrancasCli.find((c) => c.linkPagamento) || {}).linkPagamento || "";
        const linhas = ordenadas.slice(0, 5).map((c) => {
            const atras = c.vencimento && c.vencimento < hoje;
            return `<div class="flex items-center justify-between text-[12px] bg-white/70 rounded-lg px-2.5 py-1.5 border border-rose-100">
                <span class="${atras ? "text-rose-700 font-semibold" : "text-slate-600"}">Venc. ${brDate(c.vencimento)}${atras ? " · vencida" : ""}</span>
                <strong class="text-slate-800">${brl(c.valor)}</strong></div>`;
        }).join("");
        return `
        <div class="bg-rose-50 border border-rose-200 rounded-3xl p-4 shadow-sm">
            <div class="flex items-start gap-3">
                <div class="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0"><i class="fa-solid fa-file-invoice-dollar"></i></div>
                <div class="flex-1 min-w-0">
                    <h2 class="text-sm font-extrabold text-rose-800">Pagamento pendente com a consultoria</h2>
                    <p class="text-[11px] text-rose-600">${vencidas.length} fatura(s) vencida(s) · total em aberto ${brl(total)}</p>
                    <div class="mt-2 space-y-1">${linhas}</div>
                    <div class="mt-2.5 bg-white border border-rose-100 rounded-xl p-2.5">
                        <p class="text-[11px] text-slate-500">Pague via <b class="text-emerald-600"><i class="fa-brands fa-pix"></i> Pix</b> · Chave CNPJ:</p>
                        <div class="flex items-center justify-between gap-2 mt-0.5">
                            <code class="text-[13px] font-bold text-slate-800 tracking-tight">${PIX_CHAVE_FMT}</code>
                            <button data-el="copiar-pix" data-pix="${PIX_CHAVE}" class="text-[11px] font-bold text-rose-600 border border-rose-300 rounded-lg px-2.5 py-1 hover:bg-rose-50"><i class="fa-regular fa-copy"></i> Copiar</button>
                        </div>
                    </div>
                    <div class="mt-2.5 flex gap-2">
                        ${linkPag ? `<a href="${esc(linkPag)}" target="_blank" rel="noopener" class="flex-1 text-center bg-rose-600 hover:bg-rose-700 text-white font-bold py-2 rounded-xl text-xs">Pagar agora</a>` : ""}
                        <button data-el="cobranca-wpp" class="flex-1 ${linkPag ? "bg-white text-rose-700 border border-rose-300" : "bg-rose-600 hover:bg-rose-700 text-white"} font-bold py-2 rounded-xl text-xs">Falar com a consultoria</button>
                    </div>
                </div>
            </div>
        </div>`;
    }

    // ======================= LAYOUT DESKTOP (cockpit) =======================
    function htmlDesktop(d) {
        const trend = d.trend === null ? "" :
            `<span class="text-[11px] font-bold ${d.trend >= 0 ? "text-emerald-200" : "text-amber-100"}">${d.trend >= 0 ? "▲ +" : "▼ "}${d.trend.toFixed(0)}% vs. mês passado</span>`;

        // Banner da consultoria (cores do Oliver: laranja -> âmbar)
        const banner = `
        <section class="bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 rounded-3xl p-5 md:p-6 text-white shadow-xl shadow-orange-500/20 relative overflow-hidden mb-6">
            <div class="absolute -right-10 -bottom-10 w-56 h-56 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>
            <div class="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <div class="lg:col-span-8 space-y-2">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="bg-white/20 backdrop-blur text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider"><i class="fa-solid ${orientacao ? "fa-user-tie" : "fa-hand-sparkles"} mr-1"></i>${orientacao ? "Orientação da consultoria" : "Bem-vindo de volta"}</span>
                        ${consultoriaNome ? `<span class="text-orange-50 text-xs"><i class="fa-solid fa-building mr-1"></i>${esc(consultoriaNome)}</span>` : ""}
                    </div>
                    <h2 class="text-xl md:text-2xl font-black">Olá, ${esc(nome || "bem-vindo")}!</h2>
                    <p class="text-sm font-medium leading-relaxed text-orange-50">
                        ${orientacao
                            ? `“${esc(orientacao.texto)}”${orientacao.autor ? `<br><span class="text-[11px] text-orange-100">— ${esc(orientacao.autor)}</span>` : ""}`
                            : (d.preLanc.length > 0
                                ? `Você tem <strong class="text-white underline decoration-amber-200">${d.preLanc.length} nota(s)</strong> para conciliar. Revise e lance no caixa — assim seus relatórios ficam sempre atualizados.`
                                : `Envie as notas das suas compras para manter o fluxo de caixa e os relatórios da consultoria sempre atualizados.`)}
                    </p>
                    <div class="pt-1">
                        <button id="oliver-open-consultor" class="bg-white text-orange-700 hover:bg-orange-50 text-xs font-bold px-3.5 py-2 rounded-xl transition inline-flex items-center gap-2"><i class="fa-solid fa-comments"></i>Falar com a consultoria</button>
                    </div>
                </div>
                <div class="lg:col-span-4 bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/20">
                    <p class="text-xs text-orange-100 font-medium">Saldo do mês</p>
                    <h3 class="text-2xl font-black text-white mt-0.5">${brl(d.saldoMes)}</h3>
                    <div class="mt-1">${trend || `<span class="text-[11px] text-orange-100">entradas ${brl(d.entMes)}</span>`}</div>
                    <div class="mt-3 pt-3 border-t border-white/20 flex items-center justify-between text-[11px] text-orange-50">
                        <span><i class="fa-solid fa-file-invoice-dollar mr-1"></i>${d.preLanc.length} a conciliar</span>
                        <span><i class="fa-solid fa-calendar-xmark mr-1"></i>${brl(d.aPagarSemana)} a pagar</span>
                    </div>
                </div>
            </div>
        </section>`;

        // --- Coluna esquerda: envio + conciliação + extrato ---
        const semEmpresaDt = `
            <section class="bg-white rounded-3xl p-5 md:p-6 border border-amber-200 shadow-sm">
                <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2"><i class="fa-solid fa-link text-amber-600"></i><span>Vincule sua consultoria para enviar notas</span></h3>
                <p class="text-xs text-slate-500 mt-1">Informe este código à sua consultoria para liberar o acompanhamento e o envio de notas:</p>
                <div class="mt-3 text-center"><span class="font-mono font-black tracking-[0.3em] text-2xl text-orange-700 bg-orange-50 rounded-xl py-2 px-5 inline-block border border-orange-200">${esc(opts.codigo || "------")}</span></div>
            </section>`;
        const upload = temNotas ? `
            <section class="bg-white rounded-3xl p-5 md:p-6 border border-slate-200/80 shadow-sm">
                <div class="flex items-center justify-between mb-3">
                    <div>
                        <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2"><i class="fa-solid fa-cloud-arrow-up text-orange-600"></i><span>Envio rápido de notas</span></h3>
                        <p class="text-xs text-slate-500">Alimente o fluxo de caixa sem digitação manual.</p>
                    </div>
                    <span class="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-full font-bold flex items-center gap-1"><i class="fa-solid fa-robot text-[9px]"></i>OCR em breve</span>
                </div>
                <label data-el="drop" class="block border-2 border-dashed border-orange-300 bg-orange-50/40 hover:bg-orange-50 rounded-2xl p-6 text-center cursor-pointer transition-all group">
                    <input type="file" data-el="foto" accept="image/*,application/pdf,.pdf" class="hidden">
                    <div class="w-12 h-12 bg-white text-orange-600 rounded-2xl flex items-center justify-center text-xl mx-auto shadow-md group-hover:scale-110 transition-transform"><i class="fa-solid fa-file-invoice-dollar"></i></div>
                    <p class="text-sm font-bold text-slate-800 mt-2" data-el="drop-label">Arraste a nota aqui ou <span class="text-orange-600 underline">clique para enviar</span></p>
                    <div class="flex items-center justify-center gap-2 mt-2 text-[11px] text-slate-500 flex-wrap">
                        <span class="bg-white px-2.5 py-1 rounded-lg border border-slate-200"><i class="fa-regular fa-file-code text-orange-500 mr-1"></i>XML NF-e <span class="text-slate-400">(em breve)</span></span>
                        <span class="bg-white px-2.5 py-1 rounded-lg border border-slate-200"><i class="fa-regular fa-file-pdf text-rose-500 mr-1"></i>PDF</span>
                        <span class="bg-white px-2.5 py-1 rounded-lg border border-slate-200"><i class="fa-solid fa-camera text-blue-500 mr-1"></i>Foto de cupom</span>
                    </div>
                </label>
                <img data-el="preview" class="hidden w-full max-h-48 object-contain rounded-lg border border-slate-100 mt-3">
                <div data-el="campos" class="mt-3 space-y-2">
                    <p class="text-[11px] font-semibold text-slate-600">Sempre informe o que é a nota e o valor da compra:</p>
                    <input data-el="fornecedor" placeholder="O que é esta nota? (ex.: Hortifruti, Energia) *" class="w-full p-2.5 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-400">
                    <input data-el="valor" type="number" step="0.01" placeholder="Valor da compra (R$) *" class="w-full p-2.5 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-400">
                    <button data-el="enviar" class="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl text-sm">Enviar nota fiscal</button>
                </div>
                <p data-el="status" class="text-[11px] text-slate-500 text-center mt-2"></p>
            </section>` : semEmpresaDt;

        const cartoes = d.preLanc.map(cartaoPreLanc).join("");
        const extras = [];
        if (d.itensPend > 0) extras.push(`<a href="itens_resolver.html" class="flex items-center justify-between p-4 rounded-2xl bg-slate-50 border border-slate-200/80 hover:border-green-400 transition"><div class="flex items-center gap-3"><div class="w-10 h-10 rounded-xl bg-green-100 text-green-700 flex items-center justify-center"><i class="fa-solid fa-clipboard-check"></i></div><div><p class="font-bold text-sm text-slate-800">Correções</p><p class="text-xs text-slate-500">Enviadas pela consultoria</p></div></div><span class="bg-rose-500 text-white font-extrabold text-xs px-2.5 py-1 rounded-full">${d.itensPend}</span></a>`);
        if (d.vencidas > 0) extras.push(`<a href="fluxo_caixa.html" class="flex items-center justify-between p-4 rounded-2xl bg-rose-50 border border-rose-200 hover:border-rose-400 transition"><div class="flex items-center gap-3"><div class="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center"><i class="fa-solid fa-triangle-exclamation"></i></div><div><p class="font-bold text-sm text-rose-700">Contas vencidas</p><p class="text-xs text-rose-600/80">Veja no fluxo de caixa</p></div></div><span class="bg-rose-500 text-white font-extrabold text-xs px-2.5 py-1 rounded-full">${d.vencidas}</span></a>`);
        const filaVazia = `<div class="text-center py-8 text-sm text-slate-400"><i class="fa-regular fa-circle-check text-3xl text-slate-300 mb-2"></i><p>Nada a fazer no momento.${temNotas ? " Envie uma nota acima para começar." : ""}</p></div>`;
        const fila = `
            <section class="bg-white rounded-3xl p-5 md:p-6 border border-slate-200/80 shadow-sm">
                <div class="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                    <div>
                        <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2"><i class="fa-solid fa-list-check text-orange-600"></i><span>A fazer & conciliação</span></h3>
                        <p class="text-xs text-slate-500">Confira os dados da nota e lance no caixa com 1 clique.</p>
                    </div>
                    <span class="bg-rose-500 text-white font-extrabold text-xs px-2.5 py-1 rounded-full">${d.preLanc.length + (d.itensPend > 0 ? 1 : 0) + (d.vencidas > 0 ? 1 : 0)} pendente(s)</span>
                </div>
                ${d.preLanc.length > 0 ? `<button data-a="contabilizar-todas" class="w-full mb-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2.5 rounded-xl">✓ Contabilizar ${d.preLanc.length} nota(s) já enviada(s) como despesa</button>` : ""}
                <div class="space-y-3">${(cartoes + extras.join("")) || filaVazia}</div>
            </section>`;

        const linhas = d.extrato.map((m) => {
            const entrada = m.tipo === "entrada";
            const origem = m.origem === "nota" ? `<span class="bg-orange-100 text-orange-700 px-2 py-0.5 rounded text-[10px] font-bold"><i class="fa-solid fa-receipt mr-1"></i>Nota</span>`
                : (entrada ? `<span class="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-[10px] font-medium">Entrada</span>` : `<span class="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-[10px] font-medium">Lançamento</span>`);
            return `<tr>
                <td class="py-3 font-semibold text-slate-800"><div class="flex items-center gap-2"><span class="w-2 h-2 rounded-full ${entrada ? "bg-emerald-500" : "bg-rose-500"}"></span><span>${esc(m.descricao || "")}</span></div></td>
                <td class="py-3 text-slate-500">${esc(m.categoria || "—")}</td>
                <td class="py-3">${origem}</td>
                <td class="py-3 font-extrabold ${entrada ? "text-emerald-600" : "text-rose-600"} text-right whitespace-nowrap">${entrada ? "+" : "-"} ${brl(m.valor)}</td>
            </tr>`;
        }).join("");
        const extrato = `
            <section class="bg-white rounded-3xl p-5 md:p-6 border border-slate-200/80 shadow-sm">
                <div class="flex items-center justify-between mb-3">
                    <div><h3 class="font-extrabold text-slate-800 text-base">Fluxo de caixa recente</h3><p class="text-xs text-slate-500">Últimas entradas e saídas já lançadas.</p></div>
                    <a href="fluxo_caixa.html" class="text-xs font-bold text-orange-600 hover:underline">Ver caixa completo →</a>
                </div>
                <div class="overflow-x-auto">
                    <table class="w-full text-left text-xs">
                        <thead><tr class="border-b border-slate-100 text-slate-400 uppercase text-[10px] tracking-wider"><th class="pb-2 font-bold">Descrição</th><th class="pb-2 font-bold">Categoria</th><th class="pb-2 font-bold">Origem</th><th class="pb-2 font-bold text-right">Valor</th></tr></thead>
                        <tbody class="divide-y divide-slate-100">${linhas || `<tr><td colspan="4" class="text-center text-slate-400 py-8">Nenhum lançamento ainda.</td></tr>`}</tbody>
                    </table>
                </div>
            </section>`;

        // --- Coluna direita: saúde do negócio (dados reais) + consultoria ---
        const kpi = (rotulo, valor, cor, sub) => `<div class="p-4 rounded-2xl bg-slate-50 border border-slate-100">
            <div class="flex items-center justify-between text-xs text-slate-500 font-medium"><span>${rotulo}</span>${sub || ""}</div>
            <div class="text-2xl font-black ${cor} mt-1">${valor}</div></div>`;
        const avisoHoje = d.vencemHoje > 0 ? `<span class="text-amber-600 font-bold bg-amber-50 px-2 py-0.5 rounded-full">${d.vencemHoje} hoje</span>` : (d.vencidas > 0 ? `<span class="text-rose-600 font-bold bg-rose-50 px-2 py-0.5 rounded-full">${d.vencidas} vencida(s)</span>` : "");
        const saude = `
            <section class="bg-white rounded-3xl p-5 md:p-6 border border-slate-200/80 shadow-sm space-y-4">
                <div class="border-b border-slate-100 pb-3">
                    <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2"><i class="fa-solid fa-heart-pulse text-orange-600"></i><span>Saúde do negócio</span></h3>
                    <p class="text-xs text-slate-500">Seus números, atualizados em tempo real.</p>
                </div>
                ${kpi("Saldo em caixa", brl(d.saldoAtual), d.saldoAtual >= 0 ? "text-slate-800" : "text-rose-600")}
                ${kpi("A pagar na semana", brl(d.aPagarSemana), "text-rose-600", avisoHoje)}
                ${kpi("Entradas do mês", brl(d.entMes), "text-emerald-600")}
                ${kpi("Notas a conciliar", d.preLanc.length + "", "text-orange-600")}
                <div class="grid grid-cols-1 gap-2 pt-1">
                    <a href="fluxo_caixa.html" class="w-full py-2.5 bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold text-xs rounded-2xl border border-orange-200 transition flex items-center justify-center gap-2">Abrir fluxo de caixa <i class="fa-solid fa-arrow-right text-xs"></i></a>
                    <a href="indicadores.html" class="w-full py-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-2xl border border-slate-200 transition flex items-center justify-center gap-2">Meus indicadores</a>
                    ${temMargem ? `<a href="calculo_margem.html" class="w-full py-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-2xl border border-slate-200 transition flex items-center justify-center gap-2">Cálculo de margem</a>` : ""}
                </div>
            </section>`;

        const consultoriaCard = `
            <section class="bg-blue-950 text-white rounded-3xl p-5 border border-blue-900 space-y-3">
                <div class="flex items-center gap-3">
                    <div class="w-10 h-10 rounded-2xl bg-orange-600 flex items-center justify-center text-lg text-white"><i class="fa-solid fa-handshake"></i></div>
                    <div><h4 class="font-bold text-sm text-white">${consultoriaNome ? esc(consultoriaNome) : "Sua consultoria"}</h4><p class="text-xs text-blue-200">Acompanhamento do seu negócio</p></div>
                </div>
                <p class="text-xs text-blue-100/90">Dúvidas sobre notas, caixa ou metas? Fale direto com quem cuida do seu negócio.</p>
                <button id="oliver-open-consultor-2" class="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl transition inline-flex items-center justify-center gap-2"><i class="fa-brands fa-whatsapp"></i>Falar com a consultoria</button>
            </section>`;

        // --- Modal "Falar com a consultoria" (envia pelo WhatsApp de verdade) ---
        const modal = `
            <div id="oliver-modal-consultor" class="hidden fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
                <div class="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-100">
                    <div class="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div class="flex items-center gap-3">
                            <div class="w-10 h-10 rounded-2xl bg-orange-600 text-white flex items-center justify-center"><i class="fa-solid fa-headset"></i></div>
                            <div><h3 class="font-bold text-slate-800 text-sm">Falar com a consultoria</h3><p class="text-xs text-slate-400">Abre no WhatsApp com sua mensagem pronta</p></div>
                        </div>
                        <button data-m="fechar" class="text-slate-400 hover:text-slate-600 font-bold">✕</button>
                    </div>
                    <div class="space-y-3">
                        <div>
                            <label class="block text-xs font-bold text-slate-700 mb-1">Assunto</label>
                            <select data-m="assunto" class="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700">
                                <option>Dúvida sobre envio de notas fiscais</option>
                                <option>Dúvida sobre o fluxo de caixa</option>
                                <option>Ajuste no acompanhamento / metas</option>
                                <option>Outros assuntos</option>
                            </select>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-slate-700 mb-1">Mensagem</label>
                            <textarea data-m="msg" rows="3" placeholder="Escreva sua mensagem..." class="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:border-orange-500"></textarea>
                        </div>
                    </div>
                    <div class="flex gap-2 pt-1">
                        <button data-m="fechar" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs rounded-xl">Cancelar</button>
                        <button data-m="enviar" class="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl inline-flex items-center justify-center gap-2"><i class="fa-brands fa-whatsapp"></i>Enviar pelo WhatsApp</button>
                    </div>
                </div>
            </div>`;

        return `
            ${painelCobrancaHtml() ? `<div class="mb-6">${painelCobrancaHtml()}</div>` : ""}
            ${banner}
            ${recadoBoxHtml() ? `<div class="mb-6">${recadoBoxHtml()}</div>` : ""}
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div class="lg:col-span-8 space-y-6">${upload}${fila}${extrato}</div>
                <div class="lg:col-span-4 space-y-6">${saude}${consultoriaCard}</div>
            </div>
            ${modal}${datalist}`;
    }

    // ======================= MODO CAMPO (consultor no celular) =======================
    function htmlCampoPane(cd) {
        const pct = cd.meta > 0 ? Math.min(100, Math.round((cd.visitas / cd.meta) * 100)) : 0;
        const hojeExt = new Date().toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
        const head = `
            <div class="bg-gradient-to-br from-slate-800 to-slate-900 rounded-3xl p-4 text-white shadow-md relative overflow-hidden">
                <div class="absolute -right-6 -bottom-6 w-28 h-28 bg-orange-500/10 rounded-full blur-xl pointer-events-none"></div>
                <div class="relative z-10">
                    <div class="flex justify-between items-center mb-1">
                        <span class="text-[10px] font-extrabold uppercase tracking-wider bg-orange-500 px-2.5 py-1 rounded-full">Modo Campo${consultoriaNome ? " • " + esc(consultoriaNome) : ""}</span>
                        <span class="text-[11px] text-slate-300 capitalize">${esc(hojeExt)}</span>
                    </div>
                    <p class="text-sm font-bold mt-1.5">Fala, ${esc(nome || "consultor")}!</p>
                    <div class="mt-3 bg-white/10 rounded-2xl p-3 border border-white/10">
                        <div class="flex justify-between text-[11px] mb-1.5"><span class="text-slate-200 font-semibold">Meta de visitas (semana)</span><span class="font-black">${cd.visitas} / ${cd.meta}</span></div>
                        <div class="w-full h-2 bg-white/15 rounded-full overflow-hidden"><div class="h-full ${cd.visitas >= cd.meta ? "bg-emerald-400" : "bg-orange-400"}" style="width:${pct}%"></div></div>
                    </div>
                    <div class="grid grid-cols-2 gap-2.5 mt-2.5">
                        <div class="bg-white/10 rounded-2xl p-3 border border-white/10"><p class="text-[10px] text-slate-300 font-semibold">A fazer atrasadas</p><p class="text-xl font-black ${cd.pendVenc > 0 ? "text-rose-300" : "text-white"} mt-0.5">${cd.pendVenc}</p></div>
                        <div class="bg-white/10 rounded-2xl p-3 border border-white/10"><p class="text-[10px] text-slate-300 font-semibold">Follow-ups atrasados</p><p class="text-xl font-black ${cd.follow > 0 ? "text-amber-300" : "text-white"} mt-0.5">${cd.follow}</p></div>
                    </div>
                </div>
            </div>`;

        const atalho = (href, icon, label) => `<a href="${href}" class="flex-1 bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col items-center gap-1.5 active:scale-95 transition"><div class="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><i class="fa-solid ${icon}"></i></div><span class="text-[11px] font-bold text-slate-700">${label}</span></a>`;
        const atalhos = `<div class="flex gap-2.5">${atalho("relatorios.html", "fa-clipboard-check", "Vistoria")}${atalho("crm.html", "fa-handshake", "1ª Visita")}${atalho("meus_clientes.html", "fa-user-group", "Clientes")}</div>`;

        const linha = (f) => {
            const checkable = f.kind === "pend" || f.kind === "comp";
            return `<div class="flex items-start gap-2.5 p-2.5 border ${f.atrasado ? "border-rose-200 bg-rose-50/40" : "border-slate-100"} rounded-2xl" data-fila="${f.id}" data-kind="${f.kind}">
                ${checkable
                    ? `<button data-fa="check" class="w-5 h-5 mt-0.5 rounded-md border-2 border-slate-300 bg-white shrink-0 active:bg-emerald-100"></button>`
                    : `<span class="w-5 h-5 mt-0.5 rounded-md bg-amber-100 text-amber-600 flex items-center justify-center shrink-0 text-[9px]"><i class="fa-solid fa-bell"></i></span>`}
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap"><span class="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${f.tagCls}">${esc(f.tag)}</span><span class="text-[13px] font-bold text-slate-800 truncate">${esc(f.cliente)}</span></div>
                    <p class="text-[12px] text-slate-600 mt-0.5 truncate">${esc(f.titulo)}</p>
                    <p class="text-[10px] text-slate-400 mt-0.5">${esc(f.resp || "")}${f.resp && f.when ? " · " : ""}${esc(f.when || "")}</p>
                </div>
                ${f.kind === "follow" ? `<a href="crm.html" class="text-[11px] font-bold text-indigo-600 shrink-0 mt-0.5">abrir</a>` : ""}
            </div>`;
        };
        const filaCard = `
            <div class="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm space-y-2.5">
                <div class="flex items-center justify-between">
                    <h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wide">O que fazer hoje</h2>
                    ${cd.fila.length > 0 ? `<span class="bg-slate-800 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full">${cd.fila.length}</span>` : ""}
                </div>
                <div class="space-y-2" data-el="fila-campo">
                    ${cd.fila.length ? cd.fila.map(linha).join("") : `<div class="text-center py-4"><div class="w-10 h-10 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto"><i class="fa-solid fa-circle-check"></i></div><p class="text-xs font-bold text-slate-700 mt-1">Fila zerada. Tudo em dia!</p></div>`}
                </div>
            </div>`;

        const cobr = cd.cobr || [];
        const cfg = cd.cfg || { ...REGUA_PADRAO };
        const linhaCobr = (c) => {
            const atras = c.vencimento && c.vencimento < cd.hoje;
            const d = diasAteVenc(c.vencimento);
            const enviarHoje = cfg.ativa && Array.isArray(cfg.dias) && cfg.dias.includes(d);
            const wa = c.clienteTel ? waTel(c.clienteTel, msgCobr(c, cfg)) : "";
            const btnWa = wa
                ? `<a href="${wa}" target="_blank" rel="noopener" class="text-[11px] font-bold px-2 py-1 rounded-lg border ${enviarHoje ? "border-green-500 bg-green-500 text-white" : "border-green-500 text-green-600 bg-green-50"} active:bg-green-600 active:text-white flex items-center gap-1"><i class="fa-brands fa-whatsapp"></i>${enviarHoje ? "Cobrar" : ""}</a>`
                : `<button data-el="add-tel" data-cid="${c.id}" class="text-[11px] font-semibold px-2 py-1 rounded-lg border border-slate-200 text-slate-400"><i class="fa-brands fa-whatsapp"></i>+tel</button>`;
            return `<div class="flex items-center justify-between py-2.5 border-b border-slate-100 last:border-0 ${enviarHoje ? "bg-green-50/50 -mx-2 px-2 rounded-lg" : ""}" data-cobr="${c.id}">
                <div class="min-w-0"><strong class="text-[13px] text-slate-800 block truncate">${esc(c.clienteNome || "—")}${enviarHoje ? ` <span class="text-[8px] font-bold uppercase bg-green-100 text-green-700 px-1 py-0.5 rounded">hoje</span>` : ""}</strong>
                <div class="text-[11px] ${atras ? "text-rose-600" : "text-slate-500"}">Venc. ${brDate(c.vencimento)}${d != null ? " · " + quandoTxt(d) : ""}</div></div>
                <div class="flex items-center gap-1.5 shrink-0"><strong class="text-[13px] text-slate-800">${brl(c.valor)}</strong>
                ${btnWa}
                <button data-baixa="${c.id}" class="text-[11px] font-bold px-2 py-1 rounded-lg border border-emerald-500 text-emerald-600 bg-emerald-50 active:bg-emerald-500 active:text-white">Baixar</button></div>
            </div>`;
        };
        const regua = `
            <div class="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm">
                <div class="flex items-center justify-between mb-1">
                    <h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wide"><i class="fa-solid fa-money-bill-wave text-emerald-500 mr-1"></i>Régua de Cobrança</h2>
                    <span class="text-[11px] font-bold text-slate-700">${brl(cd.aReceber || 0)}</span>
                </div>
                <p class="text-[10px] text-slate-400 mb-1.5">A receber em aberto · toque no <i class="fa-brands fa-whatsapp text-green-600"></i> para cobrar</p>
                <div data-el="regua-lista">${cobr.length ? cobr.slice(0, 6).map(linhaCobr).join("") : `<p class="py-3 text-center text-[12px] text-slate-400">Nenhuma fatura em aberto. Toque em <b>+</b> para lançar.</p>`}</div>
            </div>`;

        return `<div data-pane="cockpit" class="space-y-3.5">${head}${atalhos}${filaCard}${regua}</div>`;
    }

    // Bottom sheet de registro rápido (Tarefa / Visita / Lead) — grava direto no CRM.
    function sheetCampoHtml() {
        return `
        <div data-el="sheet" class="hidden fixed inset-0 z-[70]">
            <div data-s="backdrop" class="absolute inset-0 bg-black/40"></div>
            <div class="absolute left-0 right-0 bottom-0 bg-white rounded-t-3xl p-4 pb-6 shadow-2xl space-y-3 max-w-[430px] mx-auto">
                <div class="flex items-center justify-between">
                    <h3 class="text-sm font-extrabold text-slate-800"><i class="fa-solid fa-bolt text-orange-500 mr-1"></i>Registro rápido</h3>
                    <button data-s="fechar" class="text-slate-400 w-8 h-8 rounded-full bg-slate-100 font-bold">✕</button>
                </div>
                <div>
                    <label class="text-[11px] font-semibold text-slate-500">Tipo</label>
                    <select data-s="tipo" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1">
                        <option value="tarefa">Tarefa operacional</option>
                        <option value="visita">1ª Visita (conta na meta)</option>
                        <option value="lead">Novo lead</option>
                        <option value="cobranca">Cobrança / fatura</option>
                    </select>
                </div>
                <div>
                    <label class="text-[11px] font-semibold text-slate-500" data-s="lblcli">Cliente ou prospect</label>
                    <input data-s="cliente" list="campo-clientes" placeholder="Ex.: Padaria Central" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1">
                    <datalist id="campo-clientes">${(campoData && campoData.orgs || []).filter((o) => o.nome).map((o) => `<option value="${esc(o.nome)}">🏢 ${esc(o.nome)} (loja)</option>`).join("")}${(campoData && campoData.clientes || []).map((c) => `<option value="${esc(c.nome)}">`).join("")}</datalist>
                </div>
                <div data-s="descwrap">
                    <label class="text-[11px] font-semibold text-slate-500">Descrição / próximo passo</label>
                    <input data-s="desc" placeholder="Ex.: Enviar proposta BPF até terça" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1">
                </div>
                <div data-s="valorwrap" class="hidden grid grid-cols-2 gap-2">
                    <div><label class="text-[11px] font-semibold text-slate-500">Valor R$</label>
                        <input data-s="valor" type="number" step="0.01" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1"></div>
                    <div><label class="text-[11px] font-semibold text-slate-500">Vencimento</label>
                        <input data-s="venc" type="date" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1"></div>
                </div>
                <div data-s="telwrap" class="hidden"><label class="text-[11px] font-semibold text-slate-500"><i class="fa-brands fa-whatsapp text-green-600"></i> WhatsApp do cliente</label>
                    <input data-s="tel" placeholder="Ex.: 47 99999-9999" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1"></div>
                <div>
                    <label class="text-[11px] font-semibold text-slate-500">Responsável</label>
                    <input data-s="resp" value="${esc(nome || "")}" list="resp-campo" class="w-full p-2.5 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-orange-300 mt-1">
                    <datalist id="resp-campo">${(campoData && campoData.responsaveis || []).map((r) => `<option>${esc(r)}</option>`).join("")}</datalist>
                </div>
                <button data-s="salvar" class="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-3 rounded-xl text-sm">Salvar agora</button>
                <p data-s="msg" class="text-[11px] text-center text-slate-500"></p>
            </div>
        </div>`;
    }

    // ======================= APP CELULAR (abas: Cockpit / Rotinas / Caixa / Perfil) =======================
    function htmlMobile(d) {
        const codigo = opts.codigo || "";
        const totalPend = d.preLanc.length + (d.itensPend > 0 ? 1 : 0);

        // --- Aba Cockpit ---
        const banner = `
            <div class="bg-gradient-to-br from-orange-500 via-orange-600 to-amber-600 rounded-3xl p-4 text-white shadow-md relative overflow-hidden">
                <div class="absolute -right-4 -bottom-4 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none"></div>
                <div class="flex justify-between items-center mb-1.5">
                    <span class="text-[10px] font-bold uppercase tracking-wider bg-black/20 px-2.5 py-1 rounded-full text-orange-100 flex items-center gap-1"><i class="fa-solid ${orientacao ? "fa-user-tie" : "fa-hand-sparkles"}"></i> ${orientacao ? "Orientação" : "Bem-vindo"}</span>
                    ${consultoriaNome ? `<span class="text-[10px] text-orange-100 font-medium">${esc(consultoriaNome)}</span>` : ""}
                </div>
                <p class="text-sm font-bold">Olá, ${esc(nome || "bem-vindo")}!</p>
                <p class="text-xs font-medium leading-relaxed text-white/95 mt-1">${orientacao ? `“${esc(orientacao.texto)}”${orientacao.autor ? ` <span class="text-orange-100">— ${esc(orientacao.autor)}</span>` : ""}` : (d.preLanc.length > 0 ? `Você tem <b>${d.preLanc.length} nota(s)</b> para conciliar. Confirme para manter o caixa em dia.` : `Tire foto das notas das suas compras para manter o caixa e os relatórios atualizados.`)}</p>
                <div class="mt-3 pt-2.5 border-t border-white/20 flex items-center justify-between text-[11px] text-orange-50">
                    <span><i class="fa-solid fa-file-invoice-dollar mr-1"></i>${d.preLanc.length} a conciliar</span>
                    <span><i class="fa-solid fa-calendar-xmark mr-1"></i>${brl(d.aPagarSemana)} a pagar</span>
                </div>
            </div>`;
        const semEmpresaMb = `<div class="bg-white rounded-3xl p-4 border border-amber-200 shadow-sm">
            <p class="text-sm font-black text-slate-800"><i class="fa-solid fa-link text-amber-600 mr-1"></i>Vincule sua consultoria</p>
            <p class="text-[11px] text-slate-500 mt-1">Informe este código à sua consultoria para liberar o envio de notas:</p>
            <div class="mt-2 text-center"><span class="font-mono font-black tracking-[0.25em] text-xl text-orange-700 bg-orange-50 rounded-xl py-2 px-4 inline-block border border-orange-200">${esc(opts.codigo || "------")}</span></div>
        </div>`;
        const captura = temNotas ? `
            <div class="bg-white rounded-3xl p-3.5 border border-orange-200/80 shadow-sm space-y-2">
                <div class="flex items-center justify-between px-1">
                    <div class="text-left"><h2 class="text-xs font-extrabold text-slate-800">Captura de comprovantes</h2><p class="text-[10px] text-slate-400">A nota vira conta a pagar para você confirmar</p></div>
                    <span class="bg-slate-100 text-slate-500 text-[9px] font-bold px-2 py-0.5 rounded-full">OCR em breve</span>
                </div>
                <label data-el="drop" class="block w-full bg-gradient-to-r from-orange-500 to-orange-600 active:scale-[.98] text-white font-bold py-3.5 px-4 rounded-2xl shadow-md flex items-center justify-center gap-2.5 transition text-xs cursor-pointer">
                    <span class="w-7 h-7 bg-white/20 rounded-xl flex items-center justify-center"><i class="fa-solid fa-camera text-sm"></i></span>
                    <span data-el="drop-label">Foto ou PDF da nota / recibo</span>
                    <input type="file" data-el="foto" accept="image/*,application/pdf,.pdf" class="hidden">
                </label>
                <img data-el="preview" class="hidden w-full max-h-44 object-contain rounded-lg border border-slate-100">
                <div data-el="campos" class="space-y-2">
                    <p class="text-[11px] font-semibold text-slate-600">Sempre informe o que é a nota e o valor:</p>
                    <input data-el="fornecedor" placeholder="O que é esta nota? (ex.: Hortifruti) *" class="w-full p-2.5 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-400">
                    <input data-el="valor" type="number" step="0.01" placeholder="Valor da compra (R$) *" class="w-full p-2.5 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-400">
                    <button data-el="enviar" class="w-full bg-orange-600 text-white font-bold py-2.5 rounded-xl text-sm">Enviar nota fiscal</button>
                </div>
                <p data-el="status" class="text-[11px] text-slate-500 text-center"></p>
            </div>` : semEmpresaMb;
        const cards = d.preLanc.map(cartaoPreLanc).join("");
        const extras = [];
        if (d.itensPend > 0) extras.push(`<a href="itens_resolver.html" class="flex items-center justify-between p-3 border border-slate-100 rounded-2xl bg-slate-50"><div class="flex items-center gap-2.5"><div class="w-8 h-8 bg-green-100 text-green-700 rounded-xl flex items-center justify-center"><i class="fa-solid fa-clipboard-check text-xs"></i></div><div><h3 class="text-xs font-bold text-slate-800">Correções</h3><p class="text-[10px] text-slate-400">Enviadas pela consultoria</p></div></div><span class="bg-rose-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">${d.itensPend}</span></a>`);
        const fila = `
            <div class="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm space-y-3">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-1.5"><h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wide">A fazer</h2>${totalPend > 0 ? `<span class="bg-rose-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full">${totalPend}</span>` : ""}</div>
                    <span class="text-[10px] text-orange-600 font-bold">Conciliação</span>
                </div>
                ${d.preLanc.length > 0 ? `<button data-a="contabilizar-todas" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2.5 rounded-xl">✓ Contabilizar ${d.preLanc.length} nota(s) já enviada(s)</button>` : ""}
                <div class="space-y-2.5">${(cards + extras.join("")) || `<div class="text-center py-4"><div class="w-10 h-10 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto"><i class="fa-solid fa-circle-check"></i></div><p class="text-xs font-bold text-slate-700 mt-1">Tudo em dia!</p></div>`}</div>
            </div>`;
        const kpi = (rot, val, cor) => `<div class="bg-slate-50 p-3 rounded-2xl border border-slate-100"><p class="text-[10px] text-slate-400 font-semibold">${rot}</p><p class="text-base font-black ${cor} leading-none mt-1">${val}</p></div>`;
        const saude = `
            <div class="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm space-y-3">
                <div class="flex items-center justify-between"><h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wide flex items-center gap-1.5"><i class="fa-solid fa-chart-pie text-orange-500"></i> Saúde do negócio</h2></div>
                <div class="grid grid-cols-2 gap-2.5">
                    ${kpi("Saldo em caixa", brl(d.saldoAtual), d.saldoAtual >= 0 ? "text-slate-800" : "text-rose-600")}
                    ${kpi("A pagar (semana)", brl(d.aPagarSemana), "text-rose-600")}
                    ${kpi("Entradas (mês)", brl(d.entMes), "text-emerald-600")}
                    ${kpi("Notas a conciliar", d.preLanc.length + "", "text-orange-600")}
                </div>
            </div>`;
        const paneCockpit = (ehConsultor && campoData)
            ? htmlCampoPane(campoData)
            : `<div data-pane="cockpit" class="space-y-3.5">${painelCobrancaHtml()}${banner}${recadoBoxHtml()}${captura}${fila}${saude}</div>`;

        // --- Aba Menu (todas as funções permitidas) ---
        let perms; try { perms = JSON.parse(localStorage.getItem("oliverPerms")) || { master: false, func: {} }; } catch (e) { perms = { master: false, func: {} }; }
        const menuItem = (l) => `<a href="${l.href}" class="flex items-center gap-3 p-3 bg-white rounded-2xl border border-slate-200 shadow-sm active:scale-[.99]">
            <div class="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><i class="fa-solid ${l.icon}"></i></div>
            <span class="text-sm font-semibold text-slate-800">${l.label}</span><i class="fa-solid fa-chevron-right text-slate-300 ml-auto text-xs"></i></a>`;
        let menuHtml = "";
        MENU_SECOES.forEach((sec) => {
            const its = MENU.filter((l) => l.sec === sec && podeVerMenu(l, perms));
            if (!its.length) return;
            menuHtml += `<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1 pt-2">${sec}</p>` + its.map(menuItem).join("");
        });
        const paneMenu = `<div data-pane="menu" class="hidden space-y-2">${menuHtml || '<p class="text-xs text-slate-400 text-center py-4">Nenhuma função disponível.</p>'}</div>`;

        // --- Aba Caixa ---
        const linhas = d.extrato.slice(0, 8).map((m) => {
            const entrada = m.tipo === "entrada";
            return `<div class="flex justify-between items-center py-2 border-b border-slate-100 last:border-0 text-xs">
                <div><p class="font-bold text-slate-800">${esc(m.descricao || "")}</p><p class="text-[10px] text-slate-400">${m.data ? m.data.split("-").reverse().join("/") : ""}${m.origem === "nota" ? " • Nota" : ""}</p></div>
                <span class="font-extrabold ${entrada ? "text-emerald-600" : "text-rose-600"}">${entrada ? "+" : "-"} ${brl(m.valor)}</span>
            </div>`;
        }).join("");
        const paneCaixa = `<div data-pane="caixa" class="hidden space-y-3">
            <div class="bg-white rounded-3xl p-4 border border-slate-200 shadow-sm space-y-3">
                <div class="flex justify-between items-center"><h2 class="font-bold text-sm text-slate-800">Fluxo de caixa</h2><span class="text-xs font-bold ${d.saldoAtual >= 0 ? "text-emerald-600" : "text-rose-600"}">Saldo: ${brl(d.saldoAtual)}</span></div>
                <div>${linhas || `<p class="text-xs text-slate-400 text-center py-3">Nenhum lançamento ainda.</p>`}</div>
                <a href="fluxo_caixa.html" class="block text-center bg-orange-50 text-orange-700 font-bold text-xs py-2.5 rounded-xl border border-orange-200">Abrir fluxo de caixa completo</a>
            </div>
        </div>`;

        // --- Aba Perfil ---
        const panerPerfil = `<div data-pane="perfil" class="hidden space-y-3">
            <div class="bg-white rounded-3xl p-4 border border-slate-200 shadow-sm text-center space-y-2">
                <div class="w-14 h-14 bg-orange-100 text-orange-700 rounded-full flex items-center justify-center font-bold text-xl mx-auto">${esc((nome[0] || "U").toUpperCase())}</div>
                <h2 class="font-bold text-sm text-slate-800">${esc(nome || "Usuário")}</h2>
                <div class="pt-3 border-t border-slate-100 text-left space-y-2 text-xs">
                    ${consultoriaNome ? `<div class="flex justify-between py-1"><span class="text-slate-400">Consultoria:</span><span class="font-bold text-slate-700">${esc(consultoriaNome)}</span></div>` : ""}
                    ${codigo ? `<div class="flex justify-between py-1"><span class="text-slate-400">Seu código:</span><span class="font-mono font-bold text-orange-600">${esc(codigo)}</span></div>` : ""}
                </div>
                <div class="pt-2 space-y-2">
                    <a href="configuracoes.html" class="block text-center bg-slate-50 text-slate-700 font-bold text-xs py-2.5 rounded-xl border border-slate-200">Configurações</a>
                    <a href="#" data-m="sair" class="block text-center bg-rose-50 text-rose-600 font-bold text-xs py-2.5 rounded-xl border border-rose-100">Sair</a>
                </div>
            </div>
        </div>`;

        const navBtn = (tab, icon, label, active, badge) => `<button data-tab="${tab}" class="flex flex-col items-center gap-0.5 ${active ? "text-orange-600 font-bold" : "text-slate-400 font-medium"} relative">
            <i class="fa-solid ${icon} text-base"></i><span class="text-[9px]">${label}</span>
            ${badge ? `<span class="absolute -top-1 right-2 bg-rose-500 text-white text-[8px] w-3.5 h-3.5 rounded-full flex items-center justify-center font-bold">${badge}</span>` : ""}
        </button>`;

        const cockBadge = ehConsultor ? ((campoData && campoData.fila.length) || null) : (totalPend || null);
        const btnCentral = ehConsultor
            ? `<button data-tab="__add" class="-mt-5 bg-gradient-to-tr from-orange-600 to-orange-500 active:scale-90 text-white w-12 h-12 rounded-full shadow-lg flex items-center justify-center border-4 border-slate-50"><i class="fa-solid fa-plus text-lg"></i></button>`
            : `<button data-tab="__cam" class="-mt-5 bg-gradient-to-tr from-orange-600 to-orange-500 active:scale-90 text-white w-12 h-12 rounded-full shadow-lg flex items-center justify-center border-4 border-slate-50"><i class="fa-solid fa-camera text-lg"></i></button>`;
        const naoLidas = notifs.filter((n) => !n.lida).length;
        const bellBtn = `<button data-m="bell" class="relative p-2 rounded-xl bg-white/10 text-white"><i class="fa-regular fa-bell text-sm"></i>${naoLidas > 0 ? `<span class="absolute -top-0.5 -right-0.5 bg-rose-500 text-white text-[9px] min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center font-bold">${naoLidas > 9 ? "9+" : naoLidas}</span>` : ""}</button>`;
        const headerAcoes = ehConsultor
            ? bellBtn
            : `<button data-m="consultor" class="bg-white/15 text-white text-[11px] font-semibold px-2.5 py-1.5 rounded-xl border border-white/20 flex items-center gap-1.5"><i class="fa-solid fa-comment-dots text-orange-200"></i>Consultor</button>${bellBtn}`;
        const terceiraTab = ehConsultor ? navBtn("agenda-link", "fa-calendar-days", "Agenda", false) : navBtn("caixa", "fa-chart-line", "Caixa", false);

        // Painel do sino (central de notificações)
        const notifItem = (n) => {
            const quando = (() => { try { const dt = new Date(n.criadoEm); const hoje = new Date(); const sameDay = dt.toDateString() === hoje.toDateString(); return sameDay ? dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); } catch (e) { return ""; } })();
            return `<button data-notif="${n.id}" data-url="${esc(n.url || "")}" class="w-full text-left flex items-start gap-3 p-3 rounded-2xl border ${n.lida ? "border-slate-100 bg-white" : "border-orange-200 bg-orange-50/60"} active:scale-[.99]">
                <div class="w-8 h-8 rounded-xl ${n.lida ? "bg-slate-100 text-slate-400" : "bg-orange-100 text-orange-600"} flex items-center justify-center shrink-0 mt-0.5"><i class="fa-regular ${n.lida ? "fa-bell" : "fa-bell"} text-xs"></i></div>
                <div class="flex-1 min-w-0"><p class="text-[13px] font-bold text-slate-800">${esc(n.titulo || "Oliver")}</p>
                <p class="text-[12px] text-slate-600 leading-snug">${esc(n.corpo || "")}</p>
                <p class="text-[10px] text-slate-400 mt-0.5">${quando}</p></div>
                ${n.lida ? "" : `<span class="w-2 h-2 rounded-full bg-orange-500 shrink-0 mt-1.5"></span>`}
            </button>`;
        };
        const painelNotif = `
            <div data-el="notif-panel" class="hidden absolute inset-0 z-[60] bg-black/40 flex flex-col" data-m="notif-close-bg">
                <div class="bg-white rounded-b-3xl shadow-xl max-h-[80%] flex flex-col mt-0">
                    <div class="flex items-center justify-between p-4 border-b border-slate-100">
                        <h2 class="font-extrabold text-slate-800 text-sm"><i class="fa-regular fa-bell text-orange-500 mr-1"></i>Notificações</h2>
                        <div class="flex items-center gap-2">
                            ${naoLidas > 0 ? `<button data-m="notif-todas" class="text-[11px] font-bold text-orange-600">Marcar todas</button>` : ""}
                            <button data-m="notif-close" class="w-8 h-8 rounded-full bg-slate-100 text-slate-400 font-bold">✕</button>
                        </div>
                    </div>
                    <div class="overflow-y-auto p-3 space-y-2">
                        ${notifs.length ? notifs.map(notifItem).join("") : `<div class="text-center py-10 text-slate-400 text-sm"><i class="fa-regular fa-bell-slash text-2xl mb-2 block"></i>Nenhuma notificação ainda.</div>`}
                    </div>
                </div>
            </div>`;

        return `
            <header class="bg-orange-600 text-white px-4 py-3 shrink-0 shadow-md">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2.5">
                        <div class="w-9 h-9 rounded-xl bg-white text-orange-600 flex items-center justify-center font-extrabold text-xl">O</div>
                        <div><h1 class="font-bold text-base leading-none">Oliver</h1><p class="text-[10px] text-orange-100 mt-0.5">${esc(consultoriaNome || "Seu negócio")}</p></div>
                    </div>
                    <div class="flex items-center gap-2">${headerAcoes}</div>
                </div>
            </header>
            <main data-el="scroll" class="flex-1 overflow-y-auto p-3.5 space-y-4 bg-slate-50" style="-webkit-overflow-scrolling:touch">
                ${paneCockpit}${paneMenu}${paneCaixa}${panerPerfil}
            </main>
            <nav class="bg-white border-t border-slate-200 px-4 py-2.5 flex items-center justify-around shrink-0 shadow-lg">
                ${navBtn("cockpit", "fa-compass", "Cockpit", true, cockBadge)}
                ${navBtn("menu", "fa-table-cells-large", "Menu", false)}
                ${btnCentral}
                ${terceiraTab}
                ${navBtn("perfil", "fa-user", "Perfil", false)}
            </nav>
            ${ehConsultor ? sheetCampoHtml() : ""}
            ${painelNotif}
            ${datalist}`;
    }

    // ---------- Modo Campo: concluir item da fila + registro rápido ----------
    function wireCampo(root) {
        // Concluir tarefa/compromisso em 1 toque
        root.querySelectorAll('[data-fila] [data-fa="check"]').forEach((btn) => btn.addEventListener("click", async () => {
            const row = btn.closest("[data-fila]");
            const id = row.getAttribute("data-fila"); const kind = row.getAttribute("data-kind");
            btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-check text-emerald-600 text-xs"></i>';
            try {
                if (kind === "pend") await updateDoc(doc(db, "empresas", empresaId, "crm_pendencias", id), { status: "feito", concluidoEm: new Date().toISOString() });
                else if (kind === "comp") await updateDoc(doc(db, "empresas", empresaId, "crm_compromissos", id), { status: "concluido", concluidoEm: new Date().toISOString() });
                row.style.transition = "opacity .2s"; row.style.opacity = "0.4";
                showToast("Concluído!", "Item marcado como feito.");
                setTimeout(() => montar(), 500);
            } catch (e) { btn.disabled = false; btn.innerHTML = ""; alert("Não foi possível concluir: " + e.message); }
        }));

        // Dar baixa em cobrança (Régua)
        root.querySelectorAll("[data-baixa]").forEach((btn) => btn.addEventListener("click", async () => {
            const id = btn.getAttribute("data-baixa"); btn.disabled = true; btn.textContent = "...";
            try {
                await updateDoc(doc(db, "empresas", empresaId, "cobrancas", id), { status: "pago", dataPagamento: ymdLocal() });
                showToast("Baixa registrada!", "Fatura marcada como paga.");
                setTimeout(() => montar(), 400);
            } catch (e) { btn.disabled = false; btn.textContent = "Baixar"; alert("Erro ao dar baixa: " + e.message); }
        }));

        // Adicionar WhatsApp do cliente numa cobrança sem telefone
        root.querySelectorAll('[data-el="add-tel"]').forEach((btn) => btn.addEventListener("click", async () => {
            const id = btn.getAttribute("data-cid");
            const tel = prompt("WhatsApp do cliente (com DDD):", "");
            if (tel == null || !tel.trim()) return;
            try { await updateDoc(doc(db, "empresas", empresaId, "cobrancas", id), { clienteTel: tel.trim() }); showToast("WhatsApp salvo!", "Agora dá pra cobrar com 1 toque."); setTimeout(() => montar(), 300); }
            catch (e) { alert("Erro ao salvar: " + e.message); }
        }));
    }

    function abrirSheetCampo(root) {
        const sheet = root.querySelector('[data-el="sheet"]'); if (!sheet) return;
        sheet.classList.remove("hidden");
        const fechar = () => sheet.classList.add("hidden");
        sheet.querySelectorAll('[data-s="fechar"], [data-s="backdrop"]').forEach((b) => b.onclick = fechar);
        const tipoSel = sheet.querySelector('[data-s="tipo"]');
        const descWrap = sheet.querySelector('[data-s="descwrap"]');
        const valorWrap = sheet.querySelector('[data-s="valorwrap"]');
        const telWrap = sheet.querySelector('[data-s="telwrap"]');
        const lblCli = sheet.querySelector('[data-s="lblcli"]');
        const ajustar = () => {
            const t = tipoSel.value;
            descWrap.style.display = (t === "tarefa") ? "block" : "none";
            valorWrap.style.display = (t === "cobranca") ? "grid" : "none";
            telWrap.style.display = (t === "cobranca") ? "block" : "none";
            lblCli.textContent = t === "lead" ? "Nome do lead" : "Cliente";
        };
        tipoSel.onchange = ajustar; ajustar();

        // Escolheu cliente cadastrado → puxa o WhatsApp automaticamente
        const cliInput = sheet.querySelector('[data-s="cliente"]');
        const telInput = sheet.querySelector('[data-s="tel"]');
        let clienteIdSel = "", orgIdSel = "";
        cliInput.oninput = () => {
            const nomeDig = cliInput.value.trim().toLowerCase();
            const org = (campoData && campoData.orgs || []).find((o) => (o.nome || "").toLowerCase() === nomeDig);
            if (org) { orgIdSel = org.id; clienteIdSel = ""; return; }
            orgIdSel = "";
            const match = (campoData && campoData.clientes || []).find((c) => (c.nome || "").toLowerCase() === nomeDig);
            if (match) { clienteIdSel = match.id || ""; if (match.tel) telInput.value = match.tel; } else { clienteIdSel = ""; }
        };
        const salvar = sheet.querySelector('[data-s="salvar"]');
        salvar.onclick = async () => {
            const tipo = tipoSel.value;
            const cliente = sheet.querySelector('[data-s="cliente"]').value.trim();
            const desc = sheet.querySelector('[data-s="desc"]').value.trim();
            const resp = sheet.querySelector('[data-s="resp"]').value.trim();
            const valor = parseFloat(sheet.querySelector('[data-s="valor"]').value || "0");
            const venc = sheet.querySelector('[data-s="venc"]').value;
            const msg = sheet.querySelector('[data-s="msg"]');
            if (!cliente) { msg.textContent = "Informe o cliente ou prospect."; msg.className = "text-[11px] text-center text-rose-600"; return; }
            if (tipo === "cobranca" && !(valor > 0)) { msg.textContent = "Informe o valor da cobrança."; msg.className = "text-[11px] text-center text-rose-600"; return; }
            salvar.disabled = true; msg.textContent = "Salvando..."; msg.className = "text-[11px] text-center text-slate-500";
            const hoje = ymdLocal(); const agora = new Date().toISOString();
            try {
                if (tipo === "cobranca") {
                    const comp = (venc || hoje).slice(0, 7).split("-").reverse().join("/");
                    const tel = (sheet.querySelector('[data-s="tel"]').value || "").trim();
                    await addDoc(collection(db, "empresas", empresaId, "cobrancas"), {
                        clienteNome: cliente, clienteTel: tel, clienteId: orgIdSel ? "" : (clienteIdSel || ""), orgId: orgIdSel || "", valor, competencia: comp, vencimento: venc || hoje,
                        status: "pendente", dataPagamento: null, criadoEm: agora
                    });
                } else if (tipo === "tarefa") {
                    await addDoc(collection(db, "empresas", empresaId, "crm_pendencias"), {
                        titulo: desc || ("Tarefa — " + cliente), contatoNome: cliente, responsavel: resp || nome,
                        origem: "avulsa", status: "aberto", prazo: hoje, criadoEm: agora, criadoPor: uid
                    });
                } else if (tipo === "visita") {
                    await addDoc(collection(db, "empresas", empresaId, "crm_compromissos"), {
                        titulo: desc || ("1ª Visita — " + cliente), contatoNome: cliente, tipo: "visita",
                        data: hoje + "T09:00", funcionarioUid: uid, funcionarioNome: resp || nome,
                        status: "aberto", criadoEm: agora
                    });
                } else {
                    await addDoc(collection(db, "empresas", empresaId, "crm_contatos"), {
                        nome: cliente, tipo_cadastro: "Lead", estagio_funil: "1. Prospecção",
                        responsavel: resp || nome, proximo_contato: hoje, origem_canal: "app",
                        observacao: desc || "", criadoEm: agora
                    });
                }
                showToast("Registrado!", tipo === "cobranca" ? "Fatura lançada na Régua." : tipo === "visita" ? "Visita lançada (conta na meta)." : tipo === "lead" ? "Novo lead no funil." : "Tarefa na fila.");
                sheet.classList.add("hidden");
                setTimeout(() => montar(), 400);
            } catch (e) { salvar.disabled = false; msg.textContent = "Erro: " + e.message; msg.className = "text-[11px] text-center text-rose-600"; }
        };
    }

    // ---------- Mascote Oliver (ajudante flutuante — só desktop) ----------
    function montarMascote(d) {
        if (!isDesktop) { const ex = document.getElementById("oliver-mascote"); if (ex) ex.remove(); return; }
        let el = document.getElementById("oliver-mascote");
        if (!el) {
            el = document.createElement("div");
            el.id = "oliver-mascote";
            el.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:60;display:flex;flex-direction:column;align-items:flex-end;gap:8px;";
            el.innerHTML = `
                <div id="oliver-balao" class="hidden" style="max-width:270px;background:#fff;border:1px solid #e2e8f0;box-shadow:0 12px 34px rgba(0,0,0,.14);border-radius:16px;padding:12px 14px;position:relative">
                    <button id="oliver-balao-x" style="position:absolute;top:6px;right:9px;color:#94a3b8;font-size:14px;background:none;border:0;cursor:pointer">✕</button>
                    <p style="font-size:13px;font-weight:800;color:#1e293b;margin-bottom:4px">Oi, eu sou o Oliver 👋</p>
                    <p id="oliver-dica" style="font-size:12px;color:#475569;line-height:1.45"></p>
                    <a id="oliver-balao-wa" href="#" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px;font-size:12px;font-weight:700;color:#16a34a;text-decoration:none">💬 Falar com a consultoria</a>
                </div>
                <button id="oliver-btn" aria-label="Ajuda do Oliver" title="Ajuda do Oliver" style="background:none;border:0;cursor:pointer;padding:0;transition:transform .15s;filter:drop-shadow(0 8px 12px rgba(0,0,0,.2))">
                    <img src="Mascote/oliver_ajuda.png" alt="Oliver" style="width:100px;height:auto;display:block;pointer-events:none">
                </button>`;
            document.body.appendChild(el);
            const btn = el.querySelector("#oliver-btn");
            const balao = el.querySelector("#oliver-balao");
            btn.addEventListener("click", () => balao.classList.toggle("hidden"));
            btn.addEventListener("mouseenter", () => btn.style.transform = "scale(1.05)");
            btn.addEventListener("mouseleave", () => btn.style.transform = "scale(1)");
            el.querySelector("#oliver-balao-x").addEventListener("click", () => balao.classList.add("hidden"));
            try { if (!sessionStorage.getItem("oliverBalaoVisto")) { balao.classList.remove("hidden"); sessionStorage.setItem("oliverBalaoVisto", "1"); } } catch (e) {}
        }
        const dica = el.querySelector("#oliver-dica");
        if (dica) dica.innerText = d.preLanc.length > 0
            ? `Você tem ${d.preLanc.length} nota(s) para conciliar. Revise o valor e toque em “Confirmar no caixa”.`
            : (d.itensPend > 0 ? `Há ${d.itensPend} correção(ões) a fazer no seu acompanhamento.`
                : (temNotas ? `Envie a foto de uma nota no quadro “Envio rápido” e eu lanço no seu caixa.`
                    : `Acompanhe seu saldo e contas aqui. Precisa de algo? É só chamar a consultoria.`));
        const wa = el.querySelector("#oliver-balao-wa");
        if (wa) wa.href = waLink(consultoriaTel, "Olá! Estou no app Oliver e gostaria de falar com a consultoria.");
    }

    // ---------- Toast ----------
    function showToast(titulo, desc) {
        let t = document.getElementById("oliver-toast");
        if (!t) {
            t = document.createElement("div");
            t.id = "oliver-toast";
            t.style.cssText = "position:fixed;top:18px;right:18px;z-index:80;background:#0f172a;color:#fff;padding:12px 16px;border-radius:16px;box-shadow:0 12px 30px rgba(0,0,0,.2);max-width:320px;display:none";
            document.body.appendChild(t);
        }
        t.innerHTML = `<p style="font-weight:800;font-size:13px">${esc(titulo)}</p><p style="font-size:12px;color:#cbd5e1;margin-top:2px">${esc(desc)}</p>`;
        t.style.display = "block";
        clearTimeout(t._tmr);
        t._tmr = setTimeout(() => { t.style.display = "none"; }, 3200);
    }

    // ---------- Monta e religa eventos ----------
    // Converte as notas já enviadas (pré-lançamentos pendentes) em despesas contabilizadas
    async function contabilizarTodas() {
        const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
        const meuNome = localStorage.getItem("oliverNome") || "";
        let n = 0;
        try {
            const s = await getDocs(collection(db, "usuarios", uid, "fluxo_caixa"));
            const pend = s.docs.filter((x) => x.data().status === "pre_lancamento");
            for (const docu of pend) {
                const m = docu.data();
                const dataStr = m.data || ymdLocal();
                await updateDoc(doc(db, "usuarios", uid, "fluxo_caixa", docu.id), { status: "pago", data: dataStr });
                if (opts.orgId) {
                    try {
                        const dObj = new Date(dataStr + "T00:00:00");
                        await addDoc(collection(db, "organizacoes", opts.orgId, "fechamento_despesas"), {
                            data: dataStr, diaSemana: DIAS[isNaN(dObj) ? new Date().getDay() : dObj.getDay()], origem: "nota",
                            descricao: "Nota: " + (m.descricao || "fornecedor"), valor: num(m.valor), quemRetirou: meuNome,
                            criadoEm: new Date().toISOString()
                        });
                    } catch (e) { console.error("Falha fechamento_despesas (backfill):", e); }
                }
                n++;
            }
        } catch (e) { alert("Erro ao contabilizar: " + e.message); return; }
        await montar();
        showToast("Notas contabilizadas!", n + " nota(s) viraram despesa" + (opts.orgId ? " e entraram no relatório semanal." : "."));
    }

    async function montar() {
        const d = await carregarDados();
        if (ehConsultor) { try { campoData = await carregarCampo(); } catch (e) { console.error("Modo Campo:", e); campoData = null; } }
        if (!isDesktop) { try { notifs = await carregarNotifs(); } catch (e) { notifs = []; } }
        if (!opts.souConsultoria) { try { cobrancasCli = await carregarCobrancasCliente(); } catch (e) { cobrancasCli = []; } }
        if (isDesktop) {
            mount.innerHTML = htmlDesktop(d);
            wire(mount);
            wireDesktop(mount);
            // (o ajudante Oliver é global, montado pelo oliver_ui.js em todas as telas)
        } else {
            montarAppMobile(d);
        }
    }

    // Monta o app mobile (abas) como overlay que cobre a tela toda.
    function montarAppMobile(d) {
        let ov = document.getElementById("oliver-app-mobile");
        if (!ov) {
            ov = document.createElement("div");
            ov.id = "oliver-app-mobile";
            ov.style.cssText = "position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;background:#f8fafc;font-family:Inter,system-ui,sans-serif";
            document.body.appendChild(ov);
        }
        ov.innerHTML = htmlMobile(d);
        wire(ov);
        wireMobile(ov, d);
    }

    function wireMobile(root, d) {
        const switchTab = (t) => {
            root.querySelectorAll("[data-pane]").forEach((p) => p.classList.toggle("hidden", p.getAttribute("data-pane") !== t));
            root.querySelectorAll("[data-tab]").forEach((b) => {
                const bt = b.getAttribute("data-tab"); if (bt === "__cam") return;
                const act = bt === t;
                b.classList.toggle("text-orange-600", act); b.classList.toggle("font-bold", act);
                b.classList.toggle("text-slate-400", !act); b.classList.toggle("font-medium", !act);
            });
            const sc = root.querySelector('[data-el="scroll"]'); if (sc) sc.scrollTop = 0;
        };
        root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
            const t = b.getAttribute("data-tab");
            if (t === "__cam") { switchTab("cockpit"); const f = root.querySelector('[data-el="foto"]'); if (f) f.click(); return; }
            if (t === "__add") { abrirSheetCampo(root); return; }
            if (t === "agenda-link") { location.href = "agenda.html"; return; }
            switchTab(t);
        }));

        if (ehConsultor) wireCampo(root);
        root.querySelectorAll('[data-m="consultor"]').forEach((b) => b.addEventListener("click", () => {
            window.open(waLink(consultoriaTel, `Olá! Sou ${nome || "cliente do Oliver"} e gostaria de falar com a consultoria.`), "_blank", "noopener");
        }));
        // Sino: central de notificações
        const painel = root.querySelector('[data-el="notif-panel"]');
        const abrirPainel = () => { if (painel) painel.classList.remove("hidden"); };
        const fecharPainel = () => { if (painel) painel.classList.add("hidden"); };
        const bell = root.querySelector('[data-m="bell"]'); if (bell) bell.addEventListener("click", abrirPainel);
        root.querySelectorAll('[data-m="notif-close"]').forEach((b) => b.addEventListener("click", fecharPainel));
        if (painel) painel.addEventListener("click", (e) => { if (e.target === painel) fecharPainel(); });
        // Clicar numa notificação: marca como lida e vai para a tela
        root.querySelectorAll("[data-notif]").forEach((b) => b.addEventListener("click", async () => {
            const id = b.getAttribute("data-notif"); const url = b.getAttribute("data-url") || "";
            try { await updateDoc(doc(db, "usuarios", uid, "notificacoes", id), { lida: true }); } catch (e) {}
            if (url) location.href = url; else { fecharPainel(); montar(); }
        }));
        // Marcar todas como lidas
        const todas = root.querySelector('[data-m="notif-todas"]');
        if (todas) todas.addEventListener("click", async () => {
            const naoLidas = notifs.filter((n) => !n.lida);
            try { await Promise.all(naoLidas.map((n) => updateDoc(doc(db, "usuarios", uid, "notificacoes", n.id), { lida: true }))); } catch (e) {}
            montar();
        });
        const sair = root.querySelector('[data-m="sair"]'); if (sair) sair.addEventListener("click", async (e) => {
            e.preventDefault();
            try { const m = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js"); await m.signOut(m.getAuth()); } catch (err) {}
            try { localStorage.removeItem("oliverPerms"); } catch (e2) {}
            location.href = "login.html";
        });
        // Aba inicial (master/consultoria abrem no Menu)
        if (opts.inicialTab && opts.inicialTab !== "cockpit") switchTab(opts.inicialTab);
    }

    function wire(root) {
        // Painel de cobrança: copiar a chave Pix
        const copPix = root.querySelector('[data-el="copiar-pix"]');
        if (copPix) copPix.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(copPix.getAttribute("data-pix") || PIX_CHAVE); } catch (e) {}
            copPix.innerHTML = '<i class="fa-solid fa-check"></i> Copiado';
            setTimeout(() => { copPix.innerHTML = '<i class="fa-regular fa-copy"></i> Copiar'; }, 1600);
        });

        // Painel de cobrança: falar com a consultoria pelo WhatsApp sobre as faturas
        const cobWpp = root.querySelector('[data-el="cobranca-wpp"]');
        if (cobWpp) cobWpp.addEventListener("click", () => {
            window.open(waLink(consultoriaTel, `Olá! Sou ${nome || "cliente do Oliver"} e gostaria de regularizar as faturas em aberto.`), "_blank", "noopener");
        });

        // "Fale com a consultoria": o cliente manda um recado/relato do dia
        const recBtn = root.querySelector('[data-el="recado-enviar"]');
        if (recBtn) recBtn.addEventListener("click", async () => {
            const ta = root.querySelector('[data-el="recado-txt"]');
            const st = root.querySelector('[data-el="recado-status"]');
            const texto = (ta.value || "").trim();
            if (!texto) { st.className = "text-[11px] text-center text-rose-600 mt-1.5"; st.textContent = "Escreva uma mensagem."; ta.focus(); return; }
            if (!empresaId) { st.className = "text-[11px] text-center text-rose-600 mt-1.5"; st.textContent = "Vincule sua consultoria primeiro."; return; }
            recBtn.disabled = true; st.className = "text-[11px] text-center text-slate-500 mt-1.5"; st.textContent = "Enviando…";
            try {
                await addDoc(collection(db, "empresas", empresaId, "recados"), {
                    clienteUid: uid, clienteNome: nome || "Cliente", texto, lida: false, criadoEm: new Date().toISOString()
                });
                // Avisa os consultores responsáveis (push + sino) com o texto do recado
                try {
                    const authMod = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");
                    const usr = authMod.getAuth().currentUser;
                    if (usr) {
                        const tk = await usr.getIdToken();
                        fetch("/api/notificar-atividade", { method: "POST", headers: { "Authorization": "Bearer " + tk, "Content-Type": "application/json" }, body: JSON.stringify({ acao: 'mandou um recado: "' + texto.slice(0, 100) + (texto.length > 100 ? "…" : "") + '"', url: "recados.html" }) }).catch(() => {});
                    }
                } catch (e) {}
                ta.value = ""; recBtn.disabled = false;
                st.className = "text-[11px] text-center text-emerald-600 mt-1.5"; st.textContent = "Enviado! A consultoria foi avisada. ✓";
            } catch (e) { recBtn.disabled = false; st.className = "text-[11px] text-center text-rose-600 mt-1.5"; st.textContent = "Erro ao enviar: " + e.message; }
        });

        // Contabilizar notas já enviadas (pré-lançamentos pendentes)
        const btContab = root.querySelector('[data-a="contabilizar-todas"]');
        if (btContab) btContab.addEventListener("click", async () => {
            if (!confirm("Contabilizar as notas já enviadas como despesa no caixa" + (opts.orgId ? " e no relatório semanal?" : "?"))) return;
            btContab.disabled = true; btContab.innerText = "Contabilizando...";
            await contabilizarTodas();
        });
        // Envio rápido
        const foto = root.querySelector('[data-el="foto"]');
        if (foto) {
            const drop = root.querySelector('[data-el="drop"]');
            const status = root.querySelector('[data-el="status"]');
            const preview = root.querySelector('[data-el="preview"]');
            const campos = root.querySelector('[data-el="campos"]');
            const lerNotaAuto = async (root, status) => {
                const img = fotoPronta;
                if (!img) return;
                const antes = status.innerText;
                status.innerHTML = '<span class="text-orange-600">🔍 Oliver está lendo a nota…</span>';
                try {
                    const authMod = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");
                    const usr = authMod.getAuth().currentUser;
                    if (!usr) { status.innerText = antes; return; }
                    const tk = await usr.getIdToken();
                    const r = await fetch("/api/ocr-nota", { method: "POST", headers: { "Authorization": "Bearer " + tk, "Content-Type": "application/json" }, body: JSON.stringify({ image: img }) });
                    const j = await r.json().catch(() => ({}));
                    if (img !== fotoPronta) return; // o cliente já trocou de arquivo
                    if (!j || !j.ok || !j.dados) { status.innerHTML = antes + ' <span class="text-slate-400">— ' + (j && j.aviso ? String(j.aviso) : "não consegui ler; preencha os dados abaixo") + '</span>'; return; }
                    const d = j.dados;
                    notaOCR = { dataEmissao: d.dataEmissao || "", categoria: d.categoria || "", essencial: (typeof d.essencial === "boolean" ? d.essencial : null), cnpj: d.cnpj || "", resumoItens: d.resumoItens || "" };
                    const fEl = root.querySelector('[data-el="fornecedor"]');
                    const vEl = root.querySelector('[data-el="valor"]');
                    if (fEl && !fEl.value.trim() && d.fornecedor) fEl.value = d.fornecedor;
                    if (vEl && !num(vEl.value) && d.valorTotal > 0) vEl.value = String(d.valorTotal).replace(".", ",");
                    const extra = (d.dataEmissao ? "emitida " + brDate(d.dataEmissao) : "") + (d.categoria ? " · " + d.categoria : "");
                    status.innerHTML = '<span class="text-emerald-600">✓ Oliver leu a nota</span> <span class="text-slate-400">— confira' + (extra ? " (" + extra + ")" : "") + "</span>";
                } catch (e) { status.innerText = antes; }
            };
            const processar = async (arq) => {
                if (!arq) return;
                const ehPdf = /pdf/i.test(arq.type) || /\.pdf$/i.test(arq.name || "");
                const ehImg = /^image\//.test(arq.type);
                if (!ehImg && !ehPdf) { status.innerText = "Envie uma foto (PNG/JPG) ou um PDF."; return; }
                status.innerText = ehPdf ? "Lendo PDF..." : "Processando foto...";
                try {
                    if (ehImg) {
                        fotoPronta = await comprimirImagem(arq); arquivoTipo = "image";
                        preview.src = fotoPronta; preview.classList.remove("hidden");
                    } else {
                        const dataUrl = await lerDataURL(arq); arquivoTipo = "pdf";
                        if (dataUrl.length > 1300000) { fotoPronta = ""; status.innerText = "PDF muito grande (máx ~1MB). Envie um PDF menor ou uma foto."; return; }
                        fotoPronta = dataUrl; preview.classList.add("hidden");
                    }
                    campos.classList.remove("hidden");
                    status.innerText = ehPdf ? ("PDF pronto ✓ — " + (arq.name || "arquivo")) : "Foto pronta ✓";
                    notaOCR = { dataEmissao: "", categoria: "", essencial: null, cnpj: "", resumoItens: "" };
                    // Leitura automática com IA (best-effort: se falhar, o cliente preenche na mão)
                    lerNotaAuto(root, status);
                } catch (e) { status.innerText = "Não foi possível processar o arquivo."; }
            };
            foto.addEventListener("change", (e) => processar(e.target.files[0]));
            if (drop) {
                ["dragover", "dragenter"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("drag-active"); }));
                ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("drag-active"); }));
                drop.addEventListener("drop", (e) => { if (e.dataTransfer.files && e.dataTransfer.files[0]) processar(e.dataTransfer.files[0]); });
            }
            const btn = root.querySelector('[data-el="enviar"]');
            if (btn) btn.addEventListener("click", async () => {
                if (!fotoPronta) { status.innerText = "Escolha a foto ou o PDF da nota primeiro."; return; }
                const fornecedor = root.querySelector('[data-el="fornecedor"]').value.trim();
                const valor = num(root.querySelector('[data-el="valor"]').value);
                if (!fornecedor) { status.innerText = "Diga o que é esta nota (ex.: Hortifruti, Energia)."; root.querySelector('[data-el="fornecedor"]').focus(); return; }
                if (valor <= 0) { status.innerText = "Informe o valor da compra."; root.querySelector('[data-el="valor"]').focus(); return; }
                btn.disabled = true; btn.innerText = "Enviando...";
                try {
                    const meuNome = localStorage.getItem("oliverNome") || "";
                    const envio = ymdLocal();
                    // Despesa cai no mês de EMISSÃO quando o Oliver conseguiu ler; senão, na data de envio.
                    const emissao = (notaOCR.dataEmissao && /^\d{4}-\d{2}-\d{2}$/.test(notaOCR.dataEmissao)) ? notaOCR.dataEmissao : "";
                    const dataDespesa = emissao || envio;
                    const notaRef = await addDoc(collection(db, "empresas", empresaId, "notas_fiscais"), {
                        foto: fotoPronta, arquivoTipo, fornecedor, valor, obs: "",
                        clienteNome: meuNome, clienteId: uid, orgId: opts.orgId || "",
                        enviadoPorUid: uid, enviadoPorNome: meuNome,
                        data: dataDespesa, dataEmissao: emissao, enviadaEm: envio,
                        categoria: notaOCR.categoria || "", essencial: notaOCR.essencial,
                        cnpj: notaOCR.cnpj || "", resumoItens: notaOCR.resumoItens || "",
                        criadoEm: new Date().toISOString()
                    });
                    // Nota com valor vira DESPESA automática no fluxo de caixa (ligada à nota por notaId)
                    await addDoc(collection(db, "usuarios", uid, "fluxo_caixa"), {
                        tipo: "saida", status: "pago", origem: "nota", notaId: notaRef.id,
                        descricao: fornecedor, valor, categoria: notaOCR.categoria || "Fornecedor", forma: "",
                        data: dataDespesa, temFoto: true, criadoEm: new Date().toISOString()
                    });
                    // Cliente de organização: grava também como despesa do fechamento (entra no relatório de vendas)
                    if (opts.orgId) {
                        try {
                            const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
                            const dDesp = new Date(dataDespesa + "T00:00:00");
                            await addDoc(collection(db, "organizacoes", opts.orgId, "fechamento_despesas"), {
                                data: dataDespesa, diaSemana: DIAS[isNaN(dDesp) ? new Date().getDay() : dDesp.getDay()], origem: "nota", notaId: notaRef.id,
                                descricao: "Nota: " + fornecedor, valor, quemRetirou: meuNome,
                                criadoEm: new Date().toISOString()
                            });
                        } catch (e) { console.error("Falha ao gravar despesa da organização:", e); }
                    }
                    // Avisa a consultoria por push (best-effort — não bloqueia nem falha o envio)
                    try {
                        const authMod = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");
                        const usr = authMod.getAuth().currentUser;
                        if (usr) {
                            const tk = await usr.getIdToken();
                            fetch("/api/notificar-nota", { method: "POST", headers: { "Authorization": "Bearer " + tk, "Content-Type": "application/json" }, body: JSON.stringify({ valor }) }).catch(() => {});
                        }
                    } catch (e) {}
                    fotoPronta = ""; arquivoTipo = "image";
                    notaOCR = { dataEmissao: "", categoria: "", essencial: null, cnpj: "", resumoItens: "" };
                    await montar();
                    showToast("Nota enviada!", "Lançada como despesa" + (emissao ? " em " + brDate(emissao) : "") + (opts.orgId ? " e no relatório de vendas." : "."));
                } catch (e) { status.innerText = "Erro ao enviar: " + e.message; btn.disabled = false; btn.innerText = "Enviar nota fiscal"; }
            });
        }

        // Conciliação: confirmar / descartar
        root.querySelectorAll("[data-pre]").forEach((card) => {
            const id = card.getAttribute("data-pre");
            const val = (k) => card.querySelector(`[data-f="${k}"]`);
            const bConf = card.querySelector('[data-a="confirmar"]');
            const bDesc = card.querySelector('[data-a="descartar"]');
            if (bConf) bConf.addEventListener("click", async () => {
                const valor = num(val("valor").value);
                const vencimento = val("vencimento").value;
                if (valor <= 0) { val("valor").focus(); return; }
                if (!vencimento) { val("vencimento").focus(); return; }
                bConf.disabled = true; bConf.innerHTML = "Lançando...";
                try {
                    await updateDoc(doc(db, "usuarios", uid, "fluxo_caixa", id), {
                        status: "a_pagar", tipo: "saida",
                        descricao: val("descricao").value.trim() || "Nota fiscal",
                        valor, vencimento, data: vencimento,
                        categoria: val("categoria").value.trim() || "Fornecedor"
                    });
                    await montar();
                    showToast("Lançado no caixa!", "A nota virou uma conta a pagar no seu fluxo de caixa.");
                } catch (e) { bConf.disabled = false; bConf.innerHTML = '<i class="fa-solid fa-check"></i><span>Confirmar no caixa</span>'; alert("Erro: " + e.message); }
            });
            if (bDesc) bDesc.addEventListener("click", async () => {
                if (!confirm("Descartar este pré-lançamento? A nota enviada à consultoria não é afetada.")) return;
                try { await deleteDoc(doc(db, "usuarios", uid, "fluxo_caixa", id)); await montar(); }
                catch (e) { alert("Erro: " + e.message); }
            });
        });
    }

    // Extras do desktop: modal "Falar com a consultoria" (abre o WhatsApp)
    function wireDesktop(root) {
        const modal = root.querySelector("#oliver-modal-consultor");
        const abrir = () => { if (modal) modal.classList.remove("hidden"); };
        const b1 = root.querySelector("#oliver-open-consultor");
        const b2 = root.querySelector("#oliver-open-consultor-2");
        if (b1) b1.addEventListener("click", abrir);
        if (b2) b2.addEventListener("click", abrir);
        if (modal) {
            modal.querySelectorAll('[data-m="fechar"]').forEach((b) => b.addEventListener("click", () => modal.classList.add("hidden")));
            modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.add("hidden"); });
            const env = modal.querySelector('[data-m="enviar"]');
            if (env) env.addEventListener("click", () => {
                const assunto = modal.querySelector('[data-m="assunto"]').value;
                const msg = modal.querySelector('[data-m="msg"]').value.trim();
                const texto = `Olá! Sou ${nome || "cliente do Oliver"}.\nAssunto: ${assunto}` + (msg ? `\n${msg}` : "");
                window.open(waLink(consultoriaTel, texto), "_blank", "noopener");
                modal.classList.add("hidden");
                showToast("Abrindo o WhatsApp...", "Sua mensagem foi preparada para envio.");
            });
        }
    }

    await montar();
}
