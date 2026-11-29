# Vereda · Plataforma de serviços ambientais

Plataforma em português feita em **React + JavaScript + Vite**, com API Node/Hono preparada para Vercel e integração real com **Postgres e Neon Auth** no projeto Jarne. “Vereda” é a marca provisória da apresentação. Os três perfis demonstrativos e os fluxos comerciais simulados foram preservados.

![Visão geral da plataforma](docs/screenshots/dashboard.png)

## Executar

Requisito: Node.js 22.12 ou superior. Recomendado: Node.js 24 LTS.

```bash
npm install
npm run dev
```

Abra **http://127.0.0.1:5173**. A configuração local atual usa Neon: crie uma conta pela tela de entrada. **Explorar demonstração** abre os exemplos fictícios. Para rodar somente a demonstração sem serviços externos, use `VITE_DATA_MODE=demo` em `.env.local`.

## Banco e autenticação

Contas reais usam Neon Auth, empresas com vários membros e permissões de empresa, especialista e administrador. Solicitações, obras, CRM, atendimentos, convites e auditoria são registros individuais no Postgres, com controle de versão e RLS. Documentos ficam no bucket R2 privado `jarne-documentos`, acessíveis pela API autenticada. Não há dados fictícios nas contas reais.

O administrador convida pessoas por links de uso único, válidos por sete dias, e atribui especialistas às solicitações. O atendimento segue proposta → aceite → execução → entrega → aprovação ou ajustes → avaliação. Cobranças e envio de e-mails foram adiados por decisão do usuário; as respectivas telas e rotas estão desabilitadas no modo operacional. O primeiro administrador `jarne@vereda.com.br` já está ativo, com senha definida conforme pedido do usuário.

Os arquivos `.env.local`, `api/.dev.vars` e `ops/.env.local` são ignorados pelo Git. `env:setup` cria arquivos faltantes; `env:ready` valida a estrutura sem revelar valores. O [guia de configuração e publicação](ops/README.md) descreve variáveis Vercel, migrations, arquitetura, testes reais e pendências de e-mail/arquivos. Não coloque credenciais do banco em variáveis `VITE_*`. `npm run test:neon` executa a comprovação real; `npm run test:e2e` testa a demonstração.

## Acessos de demonstração

Os três perfis podem ser selecionados na tela de entrada, com as credenciais já preenchidas.

| Perfil        | E-mail                | Senha   |
| ------------- | --------------------- | ------- |
| Empresa       | cliente@vereda.demo   | demo123 |
| Prestador     | prestador@vereda.demo | demo123 |
| Administrador | admin@vereda.demo     | demo123 |

O botão de saída no rodapé do menu permite trocar de perfil sem apagar as alterações da sessão. O prestador de exemplo é o engenheiro Rafael Mendes. O administrador consegue operar as demandas das sete categorias.

## O que está implementado

As funcionalidades comerciais e os preços abaixo descrevem a **demonstração**. O modo operacional mantém os recursos de gestão e atendimento, sem checkout, assinaturas, repasses ou dados fictícios.

### Portal da empresa

- Dashboard com indicadores derivados dos registros, solicitações recentes e atalhos, sem o quadro “Seu plano”.
- Catálogo com as sete especialidades: jurídico, engenharia orçamentista, crédito, seguros, marketing, gestão comercial e gestão de obras.
- Detalhamento do serviço, entregáveis, condições e prazo. O catálogo não antecipa preços dos especialistas.
- Nova solicitação com campos específicos por categoria, prioridade, prazo e anexo.
- Busca, filtros, paginação, visualização em lista/cartões e exportação de solicitações em CSV.
- Proposta em PDF, aceite nominal simulado, contratação e acompanhamento por etapas.
- Conversa local com o especialista, envio e download de documentos.
- Aprovação de entrega, solicitação de ajustes e avaliação de uma a cinco estrelas.
- Assinatura única de **R$ 999,90/mês**, com ativação, cancelamento e reativação demonstrativos.
- Jurídico, engenharia orçamentista, crédito/capital de giro, seguros e marketing: honorários negociados diretamente com o profissional após a solicitação, sem desconto automático.
- Gestão comercial e gestão de obras gratuitas para os clientes. A aprovação do escopo libera a execução sem checkout ou fatura adicional.
- Checkout simulado por Pix, cartão e boleto; faturas, comprovantes demonstrativos e extrato CSV.
- Documentos com busca, filtro, visualização de exemplos/imagens, upload, download e exclusão.
- Cadastro e edição de obras, orçamento, custos, avanço físico e diário de obra.
- Funil comercial com oportunidades, movimentação por seletor de etapa, edição, exclusão e exportação.
- Edição do cadastro empresarial, diretório de especialistas, notificações e suporte.

### Painel do prestador

- Dashboard com demandas, prazos e remuneração prevista.
- Carteira filtrada pelo especialista de demonstração.
- Envio de proposta, início de execução e registro da entrega.
- Conversas e documentos associados à carteira.
- Remuneração demonstrativa de **90% para o especialista e 10% para a plataforma**, com divisão por serviço no painel, no PDF e no extrato CSV. A mensalidade não entra nessa divisão.
- A seção “Nossa rede de soluções” foi retirada da visão geral.

### Painel administrativo

- Visão geral da operação, empresas e solicitações, sem a seção “Nossa rede de soluções”.
- Cadastro/edição de empresas e alteração do status da assinatura única, sem criação de novas credenciais.
- Catálogos de serviços/profissionais e a página de planos não aparecem no acesso administrativo.
- **Prospecção de clientes**: funil próprio da plataforma com contatos, origem, observações, próximos retornos, busca, filtro, edição, exclusão e exportação CSV.
- Conversão de um prospecto em empresa: os dados de contato são aproveitados no cadastro e a oportunidade é marcada como conquistada, sem duplicar o CNPJ.
- O funil administrativo é independente do CRM de cada cliente.
- Operação de solicitações das sete categorias, propostas, documentos, entregas e cobranças.
- Indicadores: volume pago, MRR da assinatura única, conclusão, satisfação, evolução mensal e demanda por especialidade.
- Resposta aos atendimentos de suporte.

## Roteiro sugerido para apresentar ao cliente

1. Entre como **Empresa** e mostre o dashboard, o catálogo e os detalhes de um serviço.
2. Solicite um serviço de **engenharia**, preenchendo o contexto e o prazo.
3. Saia e entre como **Administrador**, abra a nova solicitação e envie uma proposta com escopo, preço negociado e prazo. O valor é mantido integralmente, sem desconto automático.
4. Volte ao perfil **Empresa**, aprove a proposta com o aceite nominal e confirme um pagamento simulado.
5. Entre como **Prestador**, abra a mesma solicitação, inicie a execução, anexe um material e registre a entrega. Para outras especialidades, use o Administrador.
6. Volte como **Empresa**, confira a entrega e aprove com uma avaliação. Também é possível pedir ajustes.
7. Mostre financeiro, documentos, assinatura única, obras e CRM. No Administrador, mostre prospecção, cadastro de empresas, suporte e indicadores. No Prestador, confira o líquido de 90% e a comissão de 10%.
8. Use **Restaurar demo** para retornar aos exemplos iniciais antes de uma nova apresentação.

Para uma apresentação rápida, já existem uma proposta jurídica aguardando aprovação, uma entrega de marketing para avaliar e uma solicitação de engenharia em execução.

Teste também uma solicitação de gestão comercial ou de obras: o valor permanece zero e a aprovação não gera cobrança. O cache anterior é migrado para o novo modelo, preservando solicitações, arquivos, contatos e pagamentos já registrados. Mensalidades pendentes passam para R$ 999,90 e cobranças pendentes de serviços que se tornaram gratuitos são canceladas.

## Dados da demonstração e limites desta fase

Os itens abaixo descrevem **o modo de demonstração**. Em contas reais, os dados são privados e persistem no Postgres; os limites e as etapas ainda pendentes estão no [guia da integração](ops/README.md).

- A aplicação utiliza `sessionStorage`, com estado React em memória. As alterações sobrevivem a recarregamentos e à troca de perfil **na mesma aba**. Não há sincronização entre abas, dispositivos ou visitantes.
- Encerrar a sessão da aba normalmente descarta os dados. Alguns navegadores restauram o `sessionStorage` quando restauram abas. O botão **Restaurar demo** é a forma explícita de apagar as alterações e voltar aos exemplos.
- Arquivos ficam codificados no navegador: até **1 MB por arquivo** e **3 MB de conteúdo codificado acumulado**, aproximadamente 2 MB de arquivos originais. O limite do navegador pode variar; a interface avisa quando não consegue persistir.
- O login é uma comparação local de credenciais públicas. As restrições de navegação servem apenas à demonstração e **não são autorização segura**.
- Nomes, empresas, registros profissionais, avaliações e documentos são fictícios. O CNPJ tem conferência de formato, sem validação cadastral externa.
- Pix, cartão, boleto, assinatura, aceite, mensagens, faturas, repasses, crédito e seguros são simulados. Não há integração com bancos, gateways, assinatura eletrônica, e-mail ou WhatsApp.
- O cartão é fictício e pré-configurado. Não é necessário digitar informações bancárias.
- Existe somente a assinatura de R$ 999,90. Reativações usam o valor mensal integral ilustrativo, sem pró-rata, e substituem mensalidades pendentes anteriores. Cancelamentos são imediatos na demonstração.
- Não existem franquias ou descontos por plano. Os cinco serviços especializados recebem propostas com honorários negociados; gestão comercial e de obras não têm cobrança adicional.
- A divisão de 90%/10% usa o valor bruto dos honorários na demonstração, com arredondamento por pagamento. Tarifas do provedor, tributos e estornos não são calculados. Ela não se aplica ao principal de empréstimos nem ao prêmio de seguros.
- Um novo cadastro administrativo não cria um usuário de login. A demonstração tem os três acessos fixos acima.

## Publicar na Vercel

A configuração está em [`vercel.json`](vercel.json), incluindo o redirecionamento das rotas da SPA para `index.html`. A pasta do projeto é a raiz deste repositório.

No painel da Vercel, importe o repositório com:

| Configuração          | Valor                                             |
| --------------------- | ------------------------------------------------- |
| Framework Preset      | Vite                                              |
| Install Command       | npm ci                                            |
| Build Command         | npm run build                                     |
| Output Directory      | dist                                              |
| Node.js               | 24.x                                              |
| Environment Variables | [Lista no guia](ops/README.md#publicar-na-vercel) |

Também é possível publicar pelo terminal, com sua conta Vercel:

```bash
npx vercel
```

O projeto Vercel `jarne` já existe em `claytons-projects-b5904801`. Use esse projeto e configure somente suas variáveis de Production; não criar duplicatas. O estado da publicação está em [entrega.md](ops/entrega.md). Referência: [documentação oficial de Vite na Vercel](https://vercel.com/docs/frameworks/frontend/vite).

## Respostas operacionais do novo PDF

**Como colocar online para aproximadamente 15 clientes?** Banco, login individual, membros por empresa, prestadores, administração e documentos privados já estão integrados. Cadastre as variáveis preparadas e publique no projeto Vercel existente conforme o guia. Cobranças e e-mails ficam para uma etapa posterior por decisão do usuário. O teste local dos serviços não substitui a validação do deploy no domínio final.

**O cliente paga o especialista por checkout?** Na demonstração, ele negocia com o profissional, aprova a proposta e usa o checkout simulado. Na operação real, a API do servidor deve criar uma cobrança com o provedor e devolver o checkout; o pagamento precisa ser confirmado por webhook verificado, não pelo clique no botão. Não coloque credenciais do provedor em variáveis `VITE_*` ou no frontend. A assinatura de R$ 999,90 é uma cobrança separada dos honorários.

**Quem recebe e quem repassa?** O painel representa 90% ao especialista e 10% à plataforma. Para implementar isso, o provedor pode executar o split: a cobrança é criada na conta responsável e o recebedor tem sua carteira indicada. Por exemplo, se a cobrança nasce na conta do especialista, o split pode destinar 10% à plataforma; se nasce na conta da plataforma, pode destinar 90% ao especialista. A titularidade da cobrança, o responsável por estornos e as condições de faturamento precisam ser definidos antes da integração. A demonstração não movimenta dinheiro nem escolhe uma conta recebedora real.

Como referência técnica, o [guia oficial de split do Asaas](https://docs.asaas.com/docs/split-de-pagamento) exige contas/carteiras dos recebedores e prevê split fixo ou percentual. O percentual do Asaas incide sobre o **valor líquido após as tarifas**, enquanto esta demonstração mostra 90%/10% sobre o bruto. Essa diferença deve ser tratada na definição comercial e na integração. Consulte também a [documentação de checkout](https://docs.asaas.com/docs/checkout). O Asaas é um exemplo de provedor, não está conectado à aplicação.

**Como incluir a prospecção no administrador?** A aba já está implementada em `/prospeccao`, com fluxo de Prospecção → Demonstração → Negociação → Cliente conquistado. Use “Cadastrar como cliente” no cartão para completar os dados da empresa e vincular o cadastro ao prospecto. Não há envio automático de e-mail ou WhatsApp.

Para conferir somente os arquivos estáticos de produção localmente (o preview não fornece API):

```bash
npm run build
npm run preview
```

## Verificação

```bash
npm test
npx playwright install chromium
npm run test:e2e
npm run test:neon
npm run build
```

Os testes de domínio verificam a assinatura única, divisão 90/10 com centavos, transições, aprovação sem cobrança, migração do cache e idempotência do pagamento. Os testes de navegador cobrem o percurso entre os três perfis, assinatura, arquivos, CRM, obras, cadastro, carteiras, navegação mobile, telas removidas, propostas gratuitas, comissão e conversão de prospectos.

```bash
npm run format
npm run format:check
```

## Organização do código

```text
src/
  App.jsx                  Login, rotas, navegação e estrutura visual
  components.jsx           Componentes, uploads e exportações
  data.js                  Catálogo, planos, perfis e exemplos iniciais
  config.js                Assinatura única e política de comissão/gratuidade
  domain.js                Regras puras de cobrança, etapas e formatação
  migrations.js            Atualização compatível do cache anterior
  store.jsx                Estado compartilhado e cache de sessão
  live-store.jsx           Estado conectado, fila de gravação e conflitos
  auth.js                  Cliente Neon Auth por proxy na mesma origem
  styles.css               Identidade visual e responsividade
  pages/
    Dashboard.jsx          Visões gerais por perfil
    Requests.jsx           Catálogo, formulários e ciclo do atendimento
    Billing.jsx            Planos, checkout e financeiro
    Management.jsx         Documentos, obras, CRM, empresas e suporte
    Prospecting.jsx        Prospecção de novos clientes da plataforma
tests/
  domain.test.js           Testes das regras
  e2e/demo.spec.js          Testes reais no Chromium
  neon/services.spec.js    Testes opt-in contra Postgres e Auth reais
server/                    API Hono, acesso Drizzle/pg e validação
api/index.js               Entrada da Function Node na Vercel
drizzle/                   Migrations SQL versionadas
ops/                       Configuração administrativa e guia da integração
```

A persistência operacional usa entidades separadas, com RLS, revisões, membros, permissões, auditoria e documentos no R2 privado. A demonstração continua isolada dessa camada. O gateway de cobrança e o envio de e-mails permanecem adiados.
