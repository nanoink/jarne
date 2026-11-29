# Cloudflare do Jarne — conta com R2 ativo

A partir de **29/11/2026**, o Jarne utiliza a conta Cloudflare **`463d66bccfb4e357de792c0bf8a8e040`**, escolhida pelo usuário no DevWorkspace. Essa conta já possuía R2 ativo e recursos do SINDBCPA. A assinatura existente foi reaproveitada.

O vínculo explícito do projeto está em [`cloudflare.project.json`](cloudflare.project.json). Os comandos locais conferem conta, endpoint e bucket antes de usar credenciais ou gravar um objeto.

## Recursos exclusivos do Jarne

- Bucket **`jarne-documentos`**, classe **Standard**, localização automática.
- Acesso público `r2.dev` **desativado** e **nenhum domínio público** associado.
- Token **Jarne - documentos runtime**, com **Object Read & Write somente em `jarne-documentos`**, sem expiração automática; pode ser revogado ou rotacionado pelo proprietário.
- Token separado **Jarne - provisionamento Codex**, com Workers Scripts Write, Hyperdrive Write e Workers R2 Storage Read. Validade até **27/02/2027, 23:59:59, horário de Brasília** (`2027-02-28T02:59:59Z`). É administrativo e não deve ser usado no runtime do aplicativo.

Os recursos SINDBCPA permaneceram com seus nomes e configurações. Não foram reutilizadas suas credenciais, buckets ou Hyperdrive. A única verificação direcionada ao bucket SINDBCPA foi um `HeadBucket` com a credencial nova do Jarne: a resposta foi **403**, comprovando a restrição, sem ler ou alterar arquivos.

## Configuração local

Valores reais ficam apenas em `ops/.env.local`, ignorado pelo Git:

| Variável                                                     | Uso                                                 |
| ------------------------------------------------------------ | --------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`                                      | Conta atual vinculada ao projeto                    |
| `CLOUDFLARE_API_TOKEN`                                       | Token administrativo, para configuração por CLI/API |
| `CLOUDFLARE_API_TOKEN_ID`, `CLOUDFLARE_API_TOKEN_EXPIRES_AT` | Metadados do token administrativo                   |
| `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ENDPOINT`             | Conta, bucket exclusivo e endpoint S3               |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`                   | Credencial S3 restrita ao bucket do Jarne           |
| `R2_API_TOKEN`, `R2_TOKEN_NAME`                              | Registro administrativo da credencial R2            |

A configuração da conta anterior foi preservada no arquivo privado `ops/.env.cloudflare-previous.local`. Seus tokens não foram revogados, mas não são mais usados pela configuração ativa. Nenhum campo Neon, Resend ou Vercel foi substituído.

`R2_DEV_BUCKET_NAME` e `HYPERDRIVE_DEV_ID` são campos antigos reservados. O bucket efetivo está em **`R2_BUCKET_NAME`**. Não preencha o Hyperdrive do Jarne com o ID do SINDBCPA.

## Verificação e resultados

```bash
npm run cloudflare:check
npm run cloudflare:test:r2
```

`cloudflare:check` faz somente leituras: valida o token, lista metadados dos serviços, confere a existência do bucket Jarne e verifica seus meios de acesso público. Os totais de Workers e Hyperdrive exibidos são da conta compartilhada, não de implantações do Jarne.

`cloudflare:test:r2` realiza um teste real: cria um arquivo pequeno com chave aleatória em `_diagnostics/`, lê e compara o conteúdo, exclui e confirma ausência. Atua somente no bucket definido no vínculo do Jarne; não percorre nem apaga arquivos existentes.

Resultados comprovados:

```text
Token: active; expira 2027-02-28T02:59:59Z.
R2: acesso confirmado; 2 recurso(s).
Bucket do projeto jarne-documentos: encontrado.
Acesso publico r2.dev: desativado.
Dominios publicos do bucket Jarne: 0.
PASS: bucket Jarne acessivel com a credencial dedicada.
PASS: gravacao e leitura reais, com conteudo identico.
PASS: objeto de teste excluido e ausencia confirmada.
```

## Limite desta etapa

O armazenamento R2 está integrado à API Node/Vercel. A interface envia arquivos reais (até 1 MB); a API valida extensão, assinatura do formato, sessão e permissão antes de gravar o objeto. O Postgres guarda somente metadados e vínculos. Download e visualização passam pela API autenticada, sem tornar o bucket público. Exclusões ocultam o documento no banco e removem o objeto; em falha de rede, a remoção pode ser repetida pelo comando `npm run documents:cleanup`.

Nenhum Worker ou Hyperdrive do Jarne foi necessário. A API Node/Vercel acessa o R2 pela interface S3 com a credencial limitada. O teste integrado comprovou escrita, leitura e exclusão pelo aplicativo, incluindo bloqueio de outra empresa e de visitantes sem sessão. Não havia documentos reais do modelo anterior para migrar.

A franquia e a cobrança R2 são compartilhadas com os demais buckets dessa conta. Não foi criada outra assinatura, alterado DNS, modificado plano ou configurado gateway de pagamentos.

Referências: [autenticação R2 e escopo por bucket](https://developers.cloudflare.com/r2/api/tokens/), [R2 com SDK JavaScript](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/), [preços R2](https://developers.cloudflare.com/r2/pricing/).

O histórico anterior à troca de conta está em [cloudflare-conta-anterior.md](cloudflare-conta-anterior.md).
