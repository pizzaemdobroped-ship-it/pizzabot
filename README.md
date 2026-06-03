# 🍕 Pizza em Dobro — Bot WhatsApp

Bot de atendimento automático via WhatsApp usando Claude Haiku + Firebase Firestore.

---

## Deploy no Railway

### 1. Variáveis de ambiente (Settings → Variables no Railway)

| Variável | Valor |
|---|---|
| `ANTHROPIC_KEY` | `sk-ant-api03-wCA78DE...` (chave do site) |
| `FIREBASE_SERVICE_ACCOUNT` | JSON da conta de serviço (ver passo 2) |

### 2. Gerar o FIREBASE_SERVICE_ACCOUNT

1. Acesse: https://console.firebase.google.com
2. Projeto **pizza-em-dobro-b525b** → Configurações → Contas de serviço
3. Clique em **Gerar nova chave privada**
4. Baixe o arquivo JSON
5. Cole o conteúdo inteiro do JSON como valor da variável `FIREBASE_SERVICE_ACCOUNT`

### 3. Subir no GitHub

```bash
git init
git add .
git commit -m "bot whatsapp pizza em dobro"
git remote add origin https://github.com/pizzaemdobroped-ship-it/pizza-bot.git
git push -u origin main
```

### 4. Conectar no Railway

1. New Project → GitHub Repository
2. Seleciona o repositório `pizza-bot`
3. Adiciona as variáveis de ambiente
4. Deploy

### 5. Escanear o QR Code

1. No Railway, abra os **Logs** do serviço
2. Um QR Code vai aparecer no terminal
3. Marco abre o WhatsApp → Dispositivos conectados → Conectar dispositivo
4. Escaneia o QR Code
5. Bot conectado ✅

---

## Como funciona

- Cliente manda mensagem no WhatsApp da pizzaria
- Claude Haiku coleta nome, endereço e itens do pedido
- Quando confirmado, salva automaticamente na coleção `orders` do Firestore
- Admin vê o pedido no painel do site normalmente

## Estrutura do pedido no Firestore

```json
{
  "nome": "Carlos Eduardo",
  "endereco": "Rua das Flores 215, Jardim América",
  "itens": [
    { "pizza": "Calabresa inteira", "obs": "borda de cheddar" },
    { "pizza": "½ Frango + ½ Margherita", "obs": "sem cebola na margherita" }
  ],
  "total_estimado": "a confirmar",
  "whatsapp": "5515999999999",
  "status": "novo",
  "origem": "whatsapp_bot",
  "ts": 1234567890
}
```
