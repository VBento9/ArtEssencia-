export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(410).json({ok:false,error:'Serviço de IA descontinuado. Utiliza o assistente externo para preparar conteúdo.'});
}
