export const metadata = { title: "Política de privacidade" };

/** Página pública exigida pela Meta para o app do Instagram (política + exclusão de dados). */
export default function PrivacidadePage() {
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-5 py-10 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold">Política de privacidade — CONNECTA CRM</h1>
      <p>
        O CONNECTA CRM é um sistema de atendimento usado por empresas clientes da CONNECTA para organizar contatos e conversas
        de WhatsApp e Instagram Direct.
      </p>
      <h2 className="text-lg font-semibold">Quais dados usamos</h2>
      <p>
        Quando uma empresa conecta a própria conta profissional do Instagram, o sistema recebe as mensagens do Direct enviadas
        para essa conta, o nome e o usuário (@) de quem escreveu, e guarda essas informações apenas para que a equipe da
        empresa responda pelo CRM. O token de acesso fica guardado cifrado.
      </p>
      <h2 className="text-lg font-semibold">Com quem compartilhamos</h2>
      <p>
        Os dados de cada empresa ficam separados e só são vistos pela equipe dessa empresa. Não vendemos nem compartilhamos
        os dados com terceiros, nem os usamos para publicidade.
      </p>
      <h2 className="text-lg font-semibold">Exclusão de dados</h2>
      <p>
        A empresa pode desconectar o Instagram a qualquer momento em CRM &gt; Instagram &gt; Desconectar, o que apaga o token de
        acesso. Para pedir a exclusão das conversas e contatos, a pessoa ou a empresa pode escrever para a CONNECTA pelos canais
        de atendimento informados em connectatrafego.com.br; a exclusão é feita em até 30 dias.
      </p>
      <p className="text-xs text-gray-500">Última atualização: dezembro de 2026.</p>
    </main>
  );
}
