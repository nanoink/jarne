# Guia de integração da API

Este guia descreve como conectar sua aplicação à API e os dados que cada
endpoint espera e devolve. Pode ser usado diretamente por um desenvolvedor
ou colado em uma IA (ChatGPT, etc.) para gerar o código de integração.

> **Aviso de seguranca:** se for colar este guia em uma IA/chat para gerar
> código, **não cole sua API key real** junto. Use o placeholder
> `SUA_API_KEY_AQUI` que aparece nos exemplos abaixo, gere o código, e só
> depois substitua pela sua chave real diretamente no seu servidor/arquivo
> de ambiente — nunca dentro de uma conversa com IA.

## Acesso

- **URL base:** `https://prospect.digitei.com.br`
- **Autenticação:** toda chamada precisa do header `x-api-key` com a sua
  API key.
- **Formato:** todas as chamadas são `POST`, corpo em JSON
  (`Content-Type: application/json`), resposta em JSON.
- **Síncrono:** a resposta já vem com o resultado pronto (pode levar
  alguns segundos em algumas buscas).
- **Limite de uso:** 30 chamadas por API key a cada 15 minutos. Se passar
  disso, a API responde `429 Too Many Requests`.
- **Onde ver sua API key:** no portal que você recebeu acesso (login e
  senha enviados separadamente). Ela aparece na sua tela inicial depois de
  logar.

## Endpoints

### 1. Buscar empresas (leads)

```
POST /api/leads/buscar
```

Busca empresas numa localização, por segmento (texto livre) **ou** por
código CNAE direto.

**Corpo da requisição — campos:**

| Campo | Obrigatório | Descrição |
|---|---|---|
| `segmento` | um dos dois com `cnae` | Texto livre, ex: `"lanchonetes"` |
| `cnae` | um dos dois com `segmento` | Código CNAE oficial (string) ou lista de códigos. Tem prioridade sobre `segmento` se os dois forem enviados. |
| `cep` | um dos dois com `uf`+`cidade` | CEP para localizar a região da busca |
| `uf` | com `cidade`, se não usar `cep` | Sigla do estado, ex: `"SP"` |
| `cidade` | com `uf`, se não usar `cep` | Nome do município |
| `limite` | opcional | Máximo de empresas retornadas (padrão 60, máximo 150) |

**Exemplo de requisição:**

```bash
curl -X POST https://prospect.digitei.com.br/api/leads/buscar \
  -H "Content-Type: application/json" \
  -H "x-api-key: SUA_API_KEY_AQUI" \
  -d '{
    "segmento": "lanchonetes",
    "cep": "13073-230",
    "limite": 30
  }'
```

**Exemplo de resposta:**

```json
{
  "segmento": "lanchonetes",
  "uf": "SP",
  "cidade": "Campinas",
  "totalDescobertas": 176,
  "totalRetornadas": 30,
  "empresas": [
    {
      "empresa": "NOME FANTASIA",
      "razaoSocial": "RAZAO SOCIAL LTDA",
      "cnpj": "00000000000000",
      "telefone": "(19) 00000000",
      "telefone2": "",
      "email": "",
      "endereco": {
        "logradouro": "RUA EXEMPLO",
        "numero": "100",
        "bairro": "CENTRO",
        "cep": "13073230",
        "municipio": "CAMPINAS",
        "uf": "SP"
      },
      "cnae": "5611201",
      "cnaeDescricao": "Restaurantes e similares",
      "porte": "MICRO EMPRESA",
      "capitalSocial": 15000,
      "abertura": "1994-02-03",
      "socio": "NOME DO SOCIO",
      "tipoPessoa": "PJ",
      "score": 9
    }
  ]
}
```

Se o `cnae` enviado não existir, a resposta vem com status `400` e uma
mensagem dizendo qual código é inválido.

### 2. Perfil do Instagram

```
POST /api/instagram/profile
```

| Campo | Obrigatório | Descrição |
|---|---|---|
| `username` | um dos dois com `profileUrl` | @usuario do Instagram, sem o @ |
| `profileUrl` | um dos dois com `username` | URL completa do perfil |

**Exemplo de requisição:**

```bash
curl -X POST https://prospect.digitei.com.br/api/instagram/profile \
  -H "Content-Type: application/json" \
  -H "x-api-key: SUA_API_KEY_AQUI" \
  -d '{ "username": "nike" }'
```

**Exemplo de resposta:**

```json
{
  "profile": {
    "username": "nike",
    "fullName": "Nike",
    "bio": "Just Do It.",
    "followers": 289592291,
    "following": 270,
    "posts": 1680,
    "verified": true,
    "private": false,
    "profilePictureUrl": "https://...",
    "externalUrl": "http://..."
  }
}
```

Se a busca não terminar a tempo, a resposta vem com status `202` e um
campo `runId` — nesse caso, repita a chamada depois de alguns segundos.

### 3. Extrair dados de uma URL

```
POST /api/scrape
```

| Campo | Obrigatório | Descrição |
|---|---|---|
| `url` | sim | URL da página a ser lida |
| `instructions` | sim | Instruções em linguagem natural do que extrair, ex: `"titulo e preco do produto"` |
| `outputFields` | opcional | Lista dos campos esperados na resposta, ex: `["titulo", "preco"]` |

**Exemplo de requisição:**

```bash
curl -X POST https://prospect.digitei.com.br/api/scrape \
  -H "Content-Type: application/json" \
  -H "x-api-key: SUA_API_KEY_AQUI" \
  -d '{
    "url": "https://exemplo.com/produto",
    "instructions": "titulo e preco do produto"
  }'
```

**Exemplo de resposta:**

```json
{
  "items": [
    { "titulo": "Nome do produto", "preco": "R$ 99,90" }
  ]
}
```

## Erros

| Status | Significado |
|---|---|
| 400 | Algum campo obrigatório faltando ou inválido |
| 401 | API key ausente ou inválida |
| 429 | Limite de chamadas excedido (30 / 15 min) |
| 502 | Falha ao processar a busca — tente novamente |

Todas as respostas de erro vêm no formato `{ "error": "mensagem" }`.
