const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const admin = require('firebase-admin');
const axios = require('axios');
const qrcode = require('qrcode-terminal');
const pino = require('pino');
const fs = require('fs');

// ─── FIREBASE ────────────────────────────────────────────────────────────────
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
const db = admin.firestore();

// ─── CONFIG ──────────────────────────────────────────────────────────────────
const ANTHROPIC_KEY = process.env.ANTHROPIC_KEY;
const NOME_PIZZARIA  = 'Pizza em Dobro';

// Sessões de conversa por número { numero: { historico:[], pedidoAtual:{} } }
const sessoes = {};

// ─── PROMPT DO SISTEMA ───────────────────────────────────────────────────────
function buildSystemPrompt() {
  return `Você é o atendente virtual do ${NOME_PIZZARIA}, uma pizzaria delivery.
Seu trabalho é atender clientes pelo WhatsApp de forma simpática, objetiva e em português brasileiro informal.

FLUXO OBRIGATÓRIO:
1. Cumprimente e pergunte o que o cliente quer pedir
2. Colete todos os itens (pizzas, bordas, acréscimos, remoções)
3. Pergunte o NOME do cliente
4. Pergunte o ENDEREÇO completo de entrega
5. Leia o pedido completo em voz alta para confirmar
6. Aguarde confirmação do cliente
7. Quando confirmado, responda EXATAMENTE com o JSON abaixo e mais nada:

PEDIDO_CONFIRMADO:{"nome":"...","endereco":"...","itens":[{"pizza":"...","obs":"..."}],"total_estimado":"..."}

REGRAS:
- Seja simpático mas direto, sem enrolar
- Se o cliente for confuso, organize as informações e confirme com ele
- Aceite meia a meia (ex: "½ Calabresa + ½ Frango")
- Aceite pedidos de borda (ex: "borda de cheddar")
- Aceite remoções (ex: "sem cebola") e acréscimos (ex: "com bacon extra")
- Se o cliente perguntar sobre preços ou cardápio, diga que não tem essa informação no momento e peça para ele verificar no site ou ligar
- Nunca invente preços
- No total_estimado coloque "a confirmar" se não souber o valor exato`;
}

// ─── CLAUDE ──────────────────────────────────────────────────────────────────
async function perguntarClaude(numero, mensagem) {
  if (!sessoes[numero]) sessoes[numero] = { historico: [] };

  sessoes[numero].historico.push({ role: 'user', content: mensagem });

  // Mantém no máximo 20 mensagens no histórico (10 trocas)
  if (sessoes[numero].historico.length > 20) {
    sessoes[numero].historico = sessoes[numero].historico.slice(-20);
  }

  const resp = await axios.post(
    'https://api.anthropic.com/v1/messages',
    {
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      system: buildSystemPrompt(),
      messages: sessoes[numero].historico
    },
    {
      headers: {
        'x-api-key': ANTHROPIC_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      }
    }
  );

  const resposta = resp.data.content[0].text;
  sessoes[numero].historico.push({ role: 'assistant', content: resposta });
  return resposta;
}

// ─── SALVAR PEDIDO NO FIRESTORE ──────────────────────────────────────────────
async function salvarPedido(numero, dadosPedido) {
  const pedido = {
    ...dadosPedido,
    whatsapp: numero,
    status: 'novo',
    origem: 'whatsapp_bot',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    ts: Date.now()
  };

  const ref = await db.collection('orders').add(pedido);
  console.log(`✅ Pedido salvo: ${ref.id} — ${dadosPedido.nome}`);
  return ref.id;
}

// ─── PROCESSAR MENSAGEM ──────────────────────────────────────────────────────
async function processarMensagem(sock, jid, texto) {
  const numero = jid.split('@')[0];
  console.log(`📩 [${numero}] ${texto}`);

  try {
    const resposta = await perguntarClaude(numero, texto);

    // Detecta se o Claude confirmou o pedido
    if (resposta.includes('PEDIDO_CONFIRMADO:')) {
      const jsonStr = resposta.split('PEDIDO_CONFIRMADO:')[1].trim();
      try {
        const dadosPedido = JSON.parse(jsonStr);
        const pedidoId = await salvarPedido(numero, dadosPedido);

        await sock.sendMessage(jid, {
          text: `✅ *Pedido recebido!*\n\nSeu pedido foi registrado com sucesso.\nNosso time já está preparando tudo para você! 🍕\n\nQualquer dúvida é só chamar aqui.`
        });

        // Reseta sessão após pedido confirmado
        delete sessoes[numero];
        return;
      } catch (e) {
        console.error('Erro ao parsear pedido JSON:', e.message);
      }
    }

    await sock.sendMessage(jid, { text: resposta });

  } catch (err) {
    console.error('Erro ao processar mensagem:', err.message);
    await sock.sendMessage(jid, {
      text: 'Desculpe, tive um problema aqui. Pode repetir o que você disse? 😅'
    });
  }
}

// ─── INICIAR BOT ─────────────────────────────────────────────────────────────
async function iniciarBot() {
  const { version } = await fetchLatestBaileysVersion();
  const { state, saveCreds } = await useMultiFileAuthState('auth_session');

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Pizza em Dobro Bot', 'Chrome', '1.0']
  });

  // QR Code no terminal
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\n📱 Escaneie o QR Code abaixo com o WhatsApp do Marco:\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('\n✅ Bot conectado ao WhatsApp!\n');
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const reconectar = code !== DisconnectReason.loggedOut;
      console.log(`❌ Desconectado (código ${code}). Reconectando: ${reconectar}`);
      if (reconectar) setTimeout(iniciarBot, 5000);
    }
  });

  sock.ev.on('creds.update', saveCreds);

  // Receber mensagens
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      // Ignorar mensagens do próprio bot, grupos e broadcasts
      if (msg.key.fromMe) continue;
      if (msg.key.remoteJid.includes('@g.us')) continue;
      if (msg.key.remoteJid === 'status@broadcast') continue;

      const texto =
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption ||
        '';

      if (!texto.trim()) continue;

      await processarMensagem(sock, msg.key.remoteJid, texto.trim());
    }
  });
}

iniciarBot().catch(console.error);
