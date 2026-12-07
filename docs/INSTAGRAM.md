# Instagram Direct no CONNECTA CRM

Usa a **API oficial da Meta** ("Instagram API com login do Instagram").

## Regras da Meta (valem para qualquer sistema oficial)

- Só dá para responder quem mandou mensagem primeiro. Não existe DM "fria".
- Até **24h** depois da última mensagem da pessoa: resposta normal.
- De 24h a **7 dias**: resposta como "atendimento humano" (etiqueta `HUMAN_AGENT`).
- Depois de 7 dias sem mensagem da pessoa, a conversa fica fechada até ela escrever de novo.
- A conta do Instagram precisa ser **profissional** (Empresa ou Criador de conteúdo).

## Passo a passo (uma vez, pela CONNECTA)

1. Entre em <https://developers.facebook.com/apps> e clique em **Criar app**.
   - Caso de uso: **Gerenciar mensagens e conteúdo no Instagram**.
   - Tipo: **Empresa**. Conecte o seu portfólio empresarial (Business Manager), se pedir.
2. No app, abra **Instagram > Configuração da API com login do Instagram**.
   Anote o **ID do app do Instagram** e a **Chave secreta do app do Instagram**.
3. Na VPS, rode o comando abaixo. Ele pede o ID e a chave secreta, digitada oculta (nunca cole em chat):

   ```bash
   sudo bash /opt/connecta/deploy/configurar-instagram.sh
   ```

   No fim, ele mostra os dados para colar na Meta. Para ver de novo:
   `sudo bash /opt/connecta/deploy/configurar-instagram.sh --mostrar`
4. De volta na Meta, ainda na mesma tela:
   - **Configurar webhooks**: cole a *URL de callback* e o *Token de verificação* que o script mostrou,
     clique em **Verificar e salvar** e assine o campo **messages**.
   - **Configurar login comercial do Instagram**: em *URL de redirecionamento OAuth*, cole
     `https://sistema.connectatrafego.com.br/api/instagram/callback`.
5. Em **Configurações do app > Básico**:
   - *URL da Política de Privacidade*: `https://sistema.connectatrafego.com.br/privacidade`
   - *URL de instruções de exclusão de dados*: a mesma página.
6. **Testar antes da aprovação**: enquanto o app está em modo de desenvolvimento, só funciona com contas
   do Instagram adicionadas em **Funções do app > Testadores do Instagram** (a conta aceita o convite em
   Instagram > Configurações > Apps e sites).
7. **Liberar para os clientes**: em **Análise do app**, peça acesso avançado a
   `instagram_business_basic` e `instagram_business_manage_messages` (e ao recurso **Human Agent**,
   para responder entre 24h e 7 dias). A Meta pede um vídeo mostrando o fluxo no CRM:
   conectar a conta, receber um Direct e responder. Depois de aprovado, publique o app (modo **Ativo**).

## No CRM (cada cliente)

Menu **Instagram > Conectar Instagram** → login do Instagram → autorizar.
As mensagens novas do Direct aparecem na tela do Instagram e na ficha do contato.
Quem pode conectar: perfil com a permissão "Conectar/desconectar o número".
Quem pode responder: perfil com a permissão "Enviar mensagens".
