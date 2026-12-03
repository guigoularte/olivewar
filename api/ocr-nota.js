// Leitura automática de nota fiscal com IA de visão (Google Gemini).
// Recebe a imagem/PDF (dataURL base64) + ID token do Firebase, devolve os dados estruturados.
// Camada gratuita: use uma GEMINI_API_KEY do Google AI Studio (aistudio.google.com/app/apikey).
const admin = require('firebase-admin');

if (!admin.apps.length) {
  try { admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) }); } catch (e) { console.error(e.message); }
}

const CATEGORIAS = [
  "Insumos / Mercadoria", "Embalagens / Descartáveis", "Limpeza / Higiene",
  "Equipamentos / Utensílios", "Manutenção / Reparos", "Serviços (contador, etc.)",
  "Despesas fixas (aluguel, energia...)", "Marketing", "Impostos / Taxas", "Outros"
];

const INSTR =
  "Você é um assistente que lê notas fiscais, cupons e recibos brasileiros a partir da imagem/PDF.\n" +
  "Extraia os dados e responda SOMENTE com um objeto JSON válido, sem texto fora dele, sem crases.\n" +
  "Campos:\n" +
  '- "fornecedor": razão social ou nome do estabelecimento emitente (string). Se não achar, "".\n' +
  '- "cnpj": apenas dígitos do CNPJ do emitente (string). Se não achar, "".\n' +
  '- "valorTotal": valor TOTAL da nota como número (ponto decimal, sem "R$"). Se não achar, 0.\n' +
  '- "dataEmissao": data de emissão no formato "AAAA-MM-DD". Se não achar, "".\n' +
  '- "categoria": a categoria do gasto, escolhendo UMA desta lista exata: ' + JSON.stringify(CATEGORIAS) + '. Se não tiver certeza, "".\n' +
  '- "essencial": true se for compra essencial para a operação de um restaurante/lanchonete (insumos, embalagens, energia, aluguel, etc.), false se for supérfluo, null se incerto.\n' +
  '- "resumoItens": um resumo curto (até 120 caracteres) do que foi comprado.\n' +
  '- "confianca": "alta", "media" ou "baixa" conforme a legibilidade.';

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'método não permitido' });

  const KEY = process.env.GEMINI_API_KEY || '';
  if (!KEY) return res.status(200).json({ ok: false, aviso: 'GEMINI_API_KEY não configurada' });
  if (!admin.apps.length) return res.status(500).json({ error: 'firebase-admin não configurado' });

  const authz = req.headers['authorization'] || '';
  const idToken = authz.startsWith('Bearer ') ? authz.slice(7) : '';
  if (!idToken) return res.status(401).json({ error: 'sem token' });
  try { await admin.auth().verifyIdToken(idToken); } catch (e) { return res.status(401).json({ error: 'token inválido' }); }

  let image = '';
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    image = b.image || '';
  } catch (e) { return res.status(400).json({ error: 'corpo inválido' }); }
  if (!image) return res.status(400).json({ error: 'sem imagem' });

  const m = /^data:([^;]+);base64,(.*)$/s.exec(image);
  if (!m) return res.status(400).json({ error: 'formato de imagem inválido' });
  const mediaType = m[1], data = m[2];

  const model = process.env.OCR_MODEL || 'gemini-2.5-flash';
  // Envia a chave pelo cabeçalho x-goog-api-key (funciona tanto para chaves AIza... quanto para o novo formato AQ.)
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: mediaType, data } }, { text: INSTR }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 800, responseMimeType: 'application/json' }
      })
    });
    if (!resp.ok) {
      const txt = await resp.text();
      console.error('Gemini erro', resp.status, txt);
      let detalhe = '';
      try { detalhe = (JSON.parse(txt).error || {}).message || ''; } catch (e) { detalhe = String(txt || '').slice(0, 160); }
      return res.status(200).json({ ok: false, aviso: 'falha na leitura (HTTP ' + resp.status + ')' + (detalhe ? ': ' + detalhe : '') });
    }
    const out = await resp.json();
    let texto = '';
    try { texto = (out.candidates[0].content.parts || []).map(p => p.text || '').join('').trim(); } catch (e) {}
    texto = texto.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    let dados;
    try { dados = JSON.parse(texto); } catch (e) {
      const j = texto.indexOf('{'), k = texto.lastIndexOf('}');
      if (j >= 0 && k > j) { try { dados = JSON.parse(texto.slice(j, k + 1)); } catch (e2) {} }
    }
    if (!dados) return res.status(200).json({ ok: false, aviso: 'não consegui interpretar a resposta' });

    // Normaliza
    const valido = CATEGORIAS.includes(dados.categoria) ? dados.categoria : '';
    const result = {
      fornecedor: String(dados.fornecedor || '').slice(0, 120),
      cnpj: String(dados.cnpj || '').replace(/\D/g, '').slice(0, 14),
      valorTotal: Number(dados.valorTotal) || 0,
      dataEmissao: /^\d{4}-\d{2}-\d{2}$/.test(dados.dataEmissao || '') ? dados.dataEmissao : '',
      categoria: valido,
      essencial: (dados.essencial === true || dados.essencial === false) ? dados.essencial : null,
      resumoItens: String(dados.resumoItens || '').slice(0, 160),
      confianca: ['alta', 'media', 'baixa'].includes(dados.confianca) ? dados.confianca : 'media'
    };
    return res.status(200).json({ ok: true, dados: result });
  } catch (e) {
    console.error(e);
    return res.status(200).json({ ok: false, aviso: 'erro: ' + e.message });
  }
};
