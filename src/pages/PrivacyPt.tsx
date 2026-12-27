import type { ComponentType, ReactNode } from 'react';

/** The privacy notice in Portuguese. Keep it the same as the English one in PrivacyPage. */
export function PrivacyPt({ Part, Mail }: { Part: ComponentType<{ title: string; children: ReactNode }>; Mail: ComponentType }) {
  return (
    <>
      <p className="text-xs text-zinc-500">Última actualização: 27 de Dezembro de 2026</p>

      <Part title="Quem gere o Tchova">
        <p>
          O Tchova é uma pequena app de conversas entre amigos, feita pela Eloviada, uma marca da Servimoz Daki, SU, LDA,
          empresa registada em Moçambique (NUEL 105077035, sede em Chipungumbira, distrito de Mossurize, Manica).
          Perguntas sobre os teus dados: <Mail />.
        </p>
      </Part>

      <Part title="O que guardamos">
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Conta:</b> o teu email, nome, @utilizador, língua, foto de perfil e texto “sobre ti” (se os adicionares) e a palavra-passe, guardada apenas de forma cifrada (hash).</li>
          <li><b>Convites e pedidos:</b> o código ou link com que te registaste, quem te convidou, e o teu próprio link e códigos. Se te registares sem código, os administradores do Tchova vêem o teu nome, @utilizador e email para decidir se aprovam a conta; se recusarem, a conta é apagada.</li>
          <li><b>Conversas:</b> as mensagens e ficheiros que envias, quem está em cada conversa, quando a leste pela última vez, e o teu estado online e “visto por último” (podes desligar estes dois em Definições → Privacidade).</li>
          <li><b>Estado:</b> as fotos e textos que publicas como estado, quem os viu e com que emoji reagiu. Desaparecem ao fim de 24 horas e são depois apagados.</li>
          <li><b>Jogos:</b> os jogos nas conversas (jogadas, resultados e pontos), para que todos na conversa vejam o tabuleiro e a pontuação. Os jogos contra o computador ficam no teu dispositivo.</li>
          <li><b>Segurança:</b> as pessoas que bloqueias e as denúncias que envias. Uma denúncia guarda uma cópia do texto da mensagem para os administradores a poderem analisar.</li>
          <li><b>Notificações:</b> se as ligares, um endereço técnico do teu navegador ou telemóvel que nos permite enviá-las.</li>
          <li><b>Registos técnicos:</b> os nossos fornecedores guardam por pouco tempo registos do servidor (como endereços IP e erros) para manter o serviço seguro e a funcionar.</li>
        </ul>
        <p>
          No teu navegador guardamos a sessão e as tuas definições (tema, língua, notificações). Não usamos publicidade,
          análise de comportamento nem cookies de rastreio, e nunca vendemos os teus dados.
        </p>
      </Part>

      <Part title="Quem vê o quê">
        <p>
          As mensagens e ficheiros só podem ser lidos pelos membros dessa conversa. Outros utilizadores podem encontrar-te
          pelo nome ou @utilizador e ver o teu nome, utilizador, foto, texto “sobre ti” e se estás online. O teu estado é
          visto pelas pessoas a quem já escreveste e pelas dos teus grupos, nunca por quem bloqueaste. Não lemos as tuas
          conversas, mas como operadores poderíamos tecnicamente aceder à base de dados: não envies nada que não queiras
          ver guardado num servidor.
        </p>
        <p>
          Se denunciares uma mensagem ou pessoa, os administradores vêem a denúncia, o teu nome e, no caso de uma mensagem,
          o que ela dizia. A pessoa denunciada não sabe quem a denunciou, e ninguém é avisado quando a bloqueias.
        </p>
      </Part>

      <Part title="Serviços que usamos">
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Supabase</b> guarda a base de dados e os ficheiros e trata das sessões.</li>
          <li><b>Cloudflare</b> serve a app e encaminha as notificações para os teus dispositivos.</li>
          <li><b>Resend</b> envia os emails da conta (confirmar o endereço, recuperar a palavra-passe).</li>
          <li><b>Serviços de notificações</b> do teu navegador ou telemóvel (por exemplo Google, Apple ou Mozilla) entregam as notificações. No navegador, o conteúdo (remetente e um excerto) vai cifrado para o teu dispositivo e estes serviços não o podem ler. Na app Android passa pela Google.</li>
        </ul>
        <p>Estes fornecedores podem tratar dados fora de Moçambique, segundo os seus próprios termos de segurança e privacidade.</p>
      </Part>

      <Part title="Durante quanto tempo">
        <p>
          Guardamos os teus dados enquanto tiveres conta. Os ficheiros e fotos enviados nas conversas ficam no servidor
          30 dias e são depois apagados automaticamente; a app guarda uma cópia no teu dispositivo (as fotos são reduzidas
          antes do envio). Os estados são apagados pouco depois das 24 horas. Se apagares uma mensagem, o texto é removido logo;
          o ficheiro fica logo escondido e é apagado em cerca de uma hora. Se apagares a conta, o teu perfil, foto, convites e ficheiros são removidos e as tuas
          mensagens aparecem como “Esta mensagem foi apagada”.
        </p>
      </Part>

      <Part title="Os teus direitos">
        <p>
          Podes ver e mudar o teu perfil nas Definições, e apagar a conta lá. Para uma cópia dos teus dados, correcções ou
          outro pedido, escreve para <Mail />. Respondemos em 30 dias.
        </p>
      </Part>

      <Part title="Idade"><p>O Tchova é para pessoas com 16 anos ou mais.</p></Part>

      <Part title="Alterações">
        <p>Se mudarmos este aviso, actualizamos a data no topo e avisamos na app quando a alteração for importante.</p>
      </Part>
    </>
  );
}
