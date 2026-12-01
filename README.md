# Central de Chamados de TI · Grupo Varanda

Este é o sistema interno de chamados de TI. O login é feito com a conta Microsoft 365 e **só são aceitos emails `@varandagrill.com.br` e `@intermezzogourmet.com.br`**.

- **Colaboradores** abrem chamados e veem **apenas os próprios**: status, responsável, histórico e comentários.
- **Administradores (TI)** veem a fila completa, assumem chamados, mudam status e prioridade e acessam o painel de métricas.
- Cada chamado registra o **departamento** (Financeiro, RH, Compras…). A fila filtra por departamento e o painel mostra os números de cada um.
- **Avisos automáticos por email** vão pelo Outlook (Microsoft Graph) nestes casos: chamado novo (para a TI), atualização e resposta (para o solicitante) e comentário do solicitante (para o técnico responsável).

**Tecnologias:** React + Vite (front-end), Supabase (banco Postgres, login e tempo real), Vercel (hospedagem e função de email).

A segurança fica no banco. As regras de RLS do Supabase garantem que um colaborador nunca leia o chamado de outra pessoa e que só administradores alterem status. Um gatilho recusa o cadastro de qualquer email fora dos domínios liberados.

---

## Passo a passo de implantação (cerca de 40 minutos)

### 1. Supabase: banco de dados

1. Crie um projeto em <https://supabase.com> (região **South America (São Paulo)**).
2. Abra **SQL Editor → New query**, cole todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e clique em **Run**.
   Se você já tinha rodado uma versão anterior, rode só [`supabase/002_dominio_intermezzo.sql`](supabase/002_dominio_intermezzo.sql).
3. Em **Project Settings → API**, anote:
   - `Project URL`
   - `anon public` key
   - `service_role` key (secreta; vai só na Vercel)

### 2. Microsoft Entra ID (Azure): login e envio de email

No portal <https://entra.microsoft.com>, com uma conta administradora do Microsoft 365:

1. Vá em **Identidade → Aplicativos → Registros de aplicativo → Novo registro**.
   - Nome: `Central de Chamados TI`
   - Tipos de conta:
     - Se `@intermezzogourmet.com.br` está **no mesmo Microsoft 365** que `@varandagrill.com.br` (aparece em *Configurações → Domínios* do mesmo admin): escolha **Somente contas neste diretório organizacional** (single tenant).
     - Se a Intermezzo tem um **Microsoft 365 separado**: escolha **Contas em qualquer diretório organizacional** (multitenant) e, no passo 3, use `https://login.microsoftonline.com/organizations` como Azure Tenant URL. O banco continua recusando qualquer domínio fora da lista. Na primeira vez, um admin da Intermezzo precisa aprovar o app.
   - URI de redirecionamento (Web): `https://SEU-PROJETO.supabase.co/auth/v1/callback`
2. Na visão geral do app, anote o **ID do aplicativo (cliente)** e o **ID do diretório (locatário)**.
3. Em **Certificados e segredos → Novo segredo do cliente**, crie o segredo e copie o **Valor** na hora.
4. Em **Permissões de API → Adicionar → Microsoft Graph**:
   - Delegadas: `email`, `openid`, `profile`, `User.Read`
   - **De aplicativo:** `Mail.Send`
   - Clique em **Conceder consentimento do administrador**.
5. Crie (ou escolha) a caixa que envia os avisos, por exemplo `ti@varandagrill.com.br`. Pode ser uma caixa compartilhada.
   > Recomendado: restrinja o `Mail.Send` só a essa caixa usando uma *Application Access Policy* do Exchange Online (`New-ApplicationAccessPolicy`).

### 3. Supabase: ativar o login Microsoft

1. Abra **Authentication → Sign In / Providers → Azure** e ative.
   - Application (client) ID: o ID do passo 2.2
   - Secret Value: o segredo do passo 2.3
   - Azure Tenant URL: `https://login.microsoftonline.com/ID-DO-LOCATARIO` (ou `.../organizations` se a Intermezzo tiver um Microsoft 365 separado; veja o passo 2.1)
2. Em **Authentication → Sign In / Providers → Email**, **desative** o cadastro por email/senha. Assim o único caminho de entrada é o Microsoft.
3. Em **Authentication → URL Configuration**:
   - Site URL: `https://SEU-PROJETO.vercel.app` (preencha depois do passo 5)
   - Redirect URLs: `https://SEU-PROJETO.vercel.app/**` e `http://localhost:5173/**`

### 4. GitHub

```bash
git remote add origin https://github.com/SUA-ORGANIZACAO/central-chamados-ti.git
git push -u origin main
```

### 5. Vercel

1. Abra **Add New → Project**, importe o repositório do GitHub. O framework detectado será Vite.
2. Em **Environment Variables**, cadastre todas as variáveis de [`.env.example`](.env.example):

| Variável | Valor |
|---|---|
| `VITE_SUPABASE_URL` | Project URL do Supabase |
| `VITE_SUPABASE_ANON_KEY` | anon key |
| `SUPABASE_URL` | Project URL do Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (**secreta**) |
| `MS_TENANT_ID` | ID do locatário |
| `MS_CLIENT_ID` | ID do aplicativo |
| `MS_CLIENT_SECRET` | segredo do aplicativo |
| `MAIL_SENDER` | `ti@varandagrill.com.br` |
| `APP_URL` | `https://SEU-PROJETO.vercel.app` |

3. Clique em **Deploy**. Depois volte ao passo 3.3 e preencha a URL final.
   Cada `git push` na branch `main` publica automaticamente.

### 6. Primeiro administrador

1. Acesse o sistema e entre uma vez com a sua conta.
2. No Supabase, em **SQL Editor**, rode:
   ```sql
   update public.profiles set role = 'admin' where email = 'seu.email@varandagrill.com.br';
   ```
3. Recarregue a página. As abas **Fila**, **Painel** e **Equipe e departamentos** vão aparecer.
   Os próximos técnicos podem ser promovidos pela aba **Equipe** (cada pessoa precisa ter entrado ao menos uma vez).

### 7. Gestores (somente leitura)

Na aba **Equipe e departamentos**, mude o papel da pessoa para **Gestor** e marque, no quadro *Gestores e departamentos acompanhados*, quais departamentos ela acompanha. Sem nenhum marcado, o gestor acompanha **todos**.

O gestor ganha a aba **Acompanhamento**, com os chamados dos seus departamentos, status, responsável e histórico. Ele não muda status, não atribui e não comenta em chamados de outras pessoas. Essas regras ficam no banco (RLS), não só na tela. Ele continua podendo abrir e acompanhar os próprios chamados normalmente.

Base criada antes desta versão: rode [`supabase/003_gestores.sql`](supabase/003_gestores.sql) uma vez.

### 8. Imagens nos chamados

Ao abrir um chamado ou comentar, é possível anexar até 6 imagens (PNG, JPG, GIF ou WEBP, até 5 MB cada): pelo botão **Adicionar imagens**, arrastando os arquivos ou colando um print (Ctrl+V) no campo de descrição. As imagens aparecem no chamado e abrem em tamanho real com um clique.

Elas ficam no Supabase Storage, num bucket **privado** (`anexos`). Quem vê o chamado vê as imagens (solicitante, TI e gestor do departamento) e mais ninguém. Gestores não enviam imagens.

Nos comentários funciona do mesmo jeito: o solicitante e a TI podem anexar até 6 imagens por comentário, inclusive sem escrever texto. O email de aviso informa quantas imagens foram anexadas.

Base criada antes desta versão: rode [`supabase/004_imagens.sql`](supabase/004_imagens.sql) e depois [`supabase/005_imagens_comentarios.sql`](supabase/005_imagens_comentarios.sql), uma vez cada.

### 9. Relatório em Excel

Na página **Painel**, o quadro **Relatório em Excel** baixa uma planilha completa, filtrada pelo período em que os chamados foram abertos (todo o histórico, este mês, mês passado, últimos 30 ou 90 dias, este ano). Abas: Resumo, Chamados (um por linha, com tempos até a 1ª resposta e até a resolução), Departamentos, Categorias, Responsáveis, Semanas, Comentários e Histórico. Os totais são fórmulas sobre a aba Chamados.

O gestor tem o mesmo quadro na aba **Acompanhamento**: a planilha dele traz só os chamados dos departamentos que ele acompanha.

---

## Rodar localmente

```bash
cp .env.example .env.local   # preencha os valores
npm install
npm run dev                  # http://localhost:5173
```

A função de email (`/api/notify`) só roda com `npx vercel dev`.

## Estrutura

```
supabase/schema.sql      tabelas, regras de acesso (RLS), gatilhos e histórico
api/notify.js            função da Vercel que envia emails via Microsoft Graph
src/App.jsx              login, abas, carregamento e tempo real
src/pages/               Login, NewTicket, TicketList, TicketDrawer, Dashboard, Team
src/lib.js               cliente Supabase, constantes e utilitários
```

## Personalização rápida

- **Categorias:** `CATS` em `src/lib.js`
- **Departamentos:** pela aba *Equipe e departamentos* (sem código)
- **Domínios liberados:** função `allowed_domains()` em `schema.sql` e a lista `DOMAINS` em `src/lib.js` e `api/notify.js` (mantenha as três iguais)
