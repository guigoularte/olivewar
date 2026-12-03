// Leitura de nota fiscal NO PRÓPRIO APARELHO (sem API paga, sem enviar a nota para fora).
// Usa o Tesseract.js (carregado globalmente via <script>) para extrair o texto da imagem
// e heurísticas simples para achar valor total, data de emissão, CNPJ e fornecedor.
// A categoria é um palpite leve; o consultor confirma/ajusta no botão "Identificar".

const CATEGORIAS = [
  "Insumos / Mercadoria", "Embalagens / Descartáveis", "Limpeza / Higiene",
  "Equipamentos / Utensílios", "Manutenção / Reparos", "Serviços (contador, etc.)",
  "Despesas fixas (aluguel, energia...)", "Marketing", "Impostos / Taxas", "Outros"
];

function moedas(txt) {
  const re = /\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}/g;
  const arr = []; let m;
  while ((m = re.exec(txt))) { const v = parseFloat(m[0].replace(/\./g, "").replace(",", ".")); if (!isNaN(v)) arr.push(v); }
  return arr;
}

function acharTotal(texto) {
  const linhas = texto.split(/\n/);
  const cand = [];
  for (const l of linhas) {
    if (/subtotal|sub-total|total\s*de\s*itens|qtd|troco|dinheiro|cart[aã]o|pix|acrescimo|desconto/i.test(l)) continue;
    if (/total|valor\s*a\s*pagar|valor\s*total|vl\.?\s*total|a\s*pagar/i.test(l)) {
      const vs = moedas(l); if (vs.length) cand.push(Math.max(...vs));
    }
  }
  if (cand.length) return Math.max(...cand);
  const todas = moedas(texto);
  return todas.length ? Math.max(...todas) : 0;
}

function acharData(texto) {
  const m = texto.match(/\b(\d{2})[\/.\-](\d{2})[\/.\-](\d{2,4})\b/);
  if (!m) return "";
  let d = m[1], mo = m[2], y = m[3];
  if (y.length === 2) y = "20" + y;
  const dd = +d, mm = +mo;
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return "";
  const yn = +y; if (yn < 2015 || yn > 2100) return "";
  return y + "-" + mo.padStart(2, "0") + "-" + d.padStart(2, "0");
}

function acharCnpj(texto) {
  const m = texto.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/);
  return m ? m[0].replace(/\D/g, "").slice(0, 14) : "";
}

function acharFornecedor(texto) {
  const linhas = texto.split(/\n/).map(s => s.trim()).filter(Boolean);
  for (const l of linhas) {
    const letras = (l.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    if (letras >= 4 && l.length <= 50 && !/cupom|fiscal|cnpj|cpf|danfe|nota\s*fiscal|consumidor|^\s*\d|endere|rua|avenida|\bav\b|bairro|cep/i.test(l)) {
      return l.replace(/\s+/g, " ").slice(0, 80);
    }
  }
  return "";
}

function adivinharCategoria(texto) {
  const t = texto.toLowerCase();
  if (/hortifruti|a[cç]ougue|distribuidora|atacad|mercado|frigor|av[ií]cola|frango|carnes|hortal|padaria|bebida/.test(t)) return "Insumos / Mercadoria";
  if (/embalagen|descart[aá]ve|\bcopo|marmit|sacola|guardanapo/.test(t)) return "Embalagens / Descartáveis";
  if (/energia|el[eé]trica|cemig|cpfl|enel|\blight\b|celesc|\b[aá]gua\b|saneamento|aluguel|internet|telefon/.test(t)) return "Despesas fixas (aluguel, energia...)";
  if (/\bg[aá]s\b|ultragaz|liquig[aá]s/.test(t)) return "Despesas fixas (aluguel, energia...)";
  if (/limpeza|detergente|higien|sanit|desinfet/.test(t)) return "Limpeza / Higiene";
  return "";
}

export function parseNota(texto) {
  if (!texto || texto.replace(/\s/g, "").length < 8) return null;
  const valorTotal = acharTotal(texto);
  const dataEmissao = acharData(texto);
  const cnpj = acharCnpj(texto);
  const fornecedor = acharFornecedor(texto);
  const categoria = CATEGORIAS.includes(adivinharCategoria(texto)) ? adivinharCategoria(texto) : "";
  if (!valorTotal && !dataEmissao && !fornecedor && !cnpj) return null;
  const temV = valorTotal > 0, temD = !!dataEmissao;
  return {
    fornecedor, cnpj, valorTotal, dataEmissao, categoria, essencial: null,
    resumoItens: "", confianca: (temV && temD) ? "media" : "baixa"
  };
}

// Lê o texto da imagem com Tesseract (idioma português). Retorna "" se indisponível.
export async function ocrTextoLocal(dataUrl, onProgresso) {
  if (!window.Tesseract) return "";
  const opts = {};
  if (onProgresso) opts.logger = (m) => { if (m.status === "recognizing text") onProgresso(m.progress); };
  const res = await window.Tesseract.recognize(dataUrl, "por", opts);
  return (res && res.data && res.data.text) || "";
}

// Lê e interpreta a nota. tipo: "image" | "pdf". PDF não é suportado (retorna null).
export async function lerNotaLocal(dataUrl, tipo, onProgresso) {
  if (tipo === "pdf") return null;
  if (!window.Tesseract) return null;
  try {
    const texto = await ocrTextoLocal(dataUrl, onProgresso);
    return parseNota(texto);
  } catch (e) { console.error("OCR local falhou:", e); return null; }
}
