import type { Metadata } from "next";
import Link from "next/link";
import { LegalContactLine, LegalSection } from "@/components/legal/legal-section";
import { LEGAL_DOCS_VERSION, readLegalContact } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Política de Privacidade",
  description:
    "Quais dados o Codit coleta, para quê, com quem compartilha, por quanto tempo guarda e como exercer seus direitos pela LGPD.",
};

const PURPOSES: ReadonlyArray<{ purpose: string; basis: string }> = [
  {
    purpose: "Criar e manter sua conta, salvar progresso, XP, projetos e certificados",
    basis: "Execução do contrato de uso (art. 7º, V)",
  },
  {
    purpose: "Mensagens, amizades, Comunidade e turmas",
    basis: "Execução do contrato de uso (art. 7º, V)",
  },
  {
    purpose: "Notificações no celular e no computador",
    basis: "Consentimento, que você pode retirar nas configurações (art. 7º, I)",
  },
  {
    purpose: "Assistente de IA e tutor Octopy",
    basis: "Consentimento ao usar o recurso (art. 7º, I)",
  },
  {
    purpose: "Relatórios de erro enviados pelo aparelho",
    basis: "Consentimento, desligado até você escolher (art. 7º, I)",
  },
  {
    purpose: "Segurança e prevenção de abuso",
    basis: "Legítimo interesse, limitado ao necessário (art. 7º, IX)",
  },
  {
    purpose: "Guardar registros exigidos por lei ou por autoridade",
    basis: "Cumprimento de obrigação legal (art. 7º, II)",
  },
];

const PROCESSORS: ReadonlyArray<{ name: string; role: string }> = [
  { name: "Supabase", role: "banco de dados, login e arquivos" },
  { name: "Vercel", role: "hospedagem do site" },
  { name: "Google Firebase", role: "entrega de notificações no celular" },
  { name: "Cloudflare", role: "conexão de chamadas de voz quando a rede bloqueia a ligação direta" },
  { name: "Judge0 e Piston", role: "execução de código em linguagens que não rodam no navegador" },
  {
    name: "Provedores de IA (Google Gemini, OpenAI, Anthropic, Mistral, Groq, DeepSeek, OpenRouter e Cloudflare)",
    role: "respostas do assistente e do tutor, apenas quando você usa esses recursos",
  },
  { name: "Giphy e Tenor", role: "GIFs que você escolhe para o status do perfil" },
  { name: "GitHub", role: "importar e enviar repositórios, apenas se você conectar sua conta" },
];

export default function PrivacyPage() {
  const contact = readLegalContact();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-8 sm:px-6 sm:py-12">
      <header className="space-y-3 border-b border-[var(--border-subtle)] pb-6">
        <p className="text-xs text-[var(--text-secondary)]">
          Versão {LEGAL_DOCS_VERSION} · Lei Geral de Proteção de Dados (Lei nº 13.709/2018)
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-3xl">
          Política de Privacidade
        </h1>
        <p className="max-w-[65ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          O Codit é uma plataforma para aprender programação. Aqui explicamos, em linguagem
          direta, o que fazemos com os seus dados. As regras de uso estão nos{" "}
          <Link href="/termos" className="font-medium text-[var(--accent-primary)] underline underline-offset-4">
            Termos de Uso
          </Link>
          .
        </p>
      </header>

      <LegalSection id="controlador" number={1} title="Quem cuida dos seus dados">
        <LegalContactLine {...contact} />
      </LegalSection>

      <LegalSection id="dados" number={2} title="Quais dados coletamos">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Conta e perfil:</strong> nome, e-mail, nome de usuário, foto e
            preferências de aparência. Portfólio e redes são opcionais.
          </li>
          <li>
            <strong>Estudo:</strong> código que você escreve nas lições e projetos, tentativas,
            testes que passaram ou falharam, XP, sequência de estudo e certificados.
          </li>
          <li>
            <strong>Convivência:</strong> amizades, mensagens, anexos, reações, bloqueios e
            denúncias.
          </li>
          <li>
            <strong>Recursos sociais opcionais:</strong> dias em que você estudou (mapa de
            estudo, privado até você mudar), conquistas no feed de amigos (só se você ativar),
            XP da semana na liga (pode sair em Dados e privacidade), duplas de sequência,
            sessões de estudo em conjunto e respostas em quizzes ao vivo.
          </li>
          <li>
            <strong>Dados técnicos:</strong> tipo de aparelho e navegador, identificador para
            notificações e relatórios de erro, só quando você ativa cada um.
          </li>
        </ul>
        <p>Não usamos seus dados para publicidade e não vendemos dados a ninguém.</p>
      </LegalSection>

      <LegalSection id="finalidades" number={3} title="Para que usamos e com qual base legal">
        <div
          className="overflow-x-auto rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          tabIndex={0}
          role="region"
          aria-label="Tabela de finalidades e bases legais"
        >
          <table className="w-full min-w-[32rem] border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--border-strong)] text-[var(--text-primary)]">
                <th scope="col" className="py-2 pr-4 font-semibold">Finalidade</th>
                <th scope="col" className="py-2 font-semibold">Base legal (LGPD)</th>
              </tr>
            </thead>
            <tbody>
              {PURPOSES.map((row) => (
                <tr key={row.purpose} className="border-b border-[var(--border-subtle)] align-top">
                  <td className="py-2 pr-4">{row.purpose}</td>
                  <td className="py-2">{row.basis}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LegalSection>

      <LegalSection id="criancas" number={4} title="Crianças e adolescentes">
        <p>
          O Codit é usado por estudantes, inclusive menores de idade. Por isso, seguimos o
          art. 14 da LGPD e tratamos esses dados sempre no melhor interesse de quem estuda:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Menores de 12 anos</strong> só devem usar o Codit com o consentimento
            específico de mãe, pai ou responsável legal, que pode pedir a exclusão da conta a
            qualquer momento pelo canal da seção 1.
          </li>
          <li>
            <strong>Adolescentes</strong> podem criar conta. Coletamos só o necessário para o
            estudo e não exibimos publicidade.
          </li>
          <li>
            Turmas criadas por professores mostram o progresso de cada aluno apenas para o
            professor da turma.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="compartilhamento" number={5} title="Com quem compartilhamos">
        <p>
          Usamos empresas que operam os dados em nosso nome, só para fazer o Codit funcionar:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          {PROCESSORS.map((item) => (
            <li key={item.name}>
              <strong>{item.name}:</strong> {item.role}.
            </li>
          ))}
        </ul>
        <p>
          <strong>Transferência internacional:</strong> parte desses serviços fica fora do
          Brasil. A transferência ocorre para cumprir o contrato de uso com você e com
          garantias contratuais de proteção, como prevê o art. 33 da LGPD.
        </p>
        <p>
          O que você publica na Comunidade, no perfil público e em projetos públicos fica
          visível para outras pessoas. Foto, capa e fundo do perfil ficam em endereços
          públicos: quem tiver o link do arquivo consegue abri-lo. Anexos do chat são privados
          e abrem só por links temporários.
        </p>
      </LegalSection>

      <LegalSection id="ia" number={6} title="Assistente de IA e tutor Octopy">
        <p>
          Ao usar o assistente ou o tutor, sua mensagem e trechos do código são enviados ao
          provedor de IA escolhido, que pode estar fora do Brasil. As condições de cada
          provedor aprovado aparecem em Minha Conta. Se você usar sua própria chave, valem
          também os termos que você aceitou com o provedor. Registramos provedor, modelo,
          quantidade de texto processado e custo estimado, e esses dados entram na exportação
          da sua conta.
        </p>
      </LegalSection>

      <LegalSection id="aparelho" number={7} title="O que fica no seu aparelho">
        <p>
          O Codit guarda no navegador ou no aplicativo suas preferências (tema, idioma,
          editor), a sessão de login, lições baixadas para estudar sem internet e tentativas
          feitas offline até elas serem enviadas. Não usamos cookies de publicidade nem
          rastreadores de terceiros. Você pode apagar esses dados limpando os dados do site no
          navegador.
        </p>
      </LegalSection>

      <LegalSection id="retencao" number={8} title="Por quanto tempo guardamos">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Conta, estudo e mensagens:</strong> enquanto a conta existir. Ao excluir a
            conta, apagamos perfil, projetos, mensagens, progresso e dispositivos de
            notificação.
          </li>
          <li>
            <strong>Histórico detalhado de digitação nas lições:</strong> 90 dias.
          </li>
          <li>
            <strong>Registros de erro técnico:</strong> 90 dias.
          </li>
          <li>
            <strong>Dados de aula ao vivo das turmas:</strong> 30 dias.
          </li>
          <li>
            <strong>Quizzes ao vivo:</strong> 30 dias.
          </li>
          <li>
            <strong>Conquistas no feed de amigos:</strong> 180 dias, ou na hora em que você
            desliga o feed.
          </li>
          <li>
            <strong>Certificados emitidos:</strong> enquanto a conta existir, para que possam
            ser verificados pelo código.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="seguranca" number={9} title="Como protegemos">
        <p>
          Cada pessoa só consegue ler e alterar os próprios dados privados: essa regra é
          verificada no banco de dados, não só no aplicativo. O código das lições e projetos
          roda isolado, sem acesso à sua conta. Chaves e senhas de serviços ficam apenas no
          servidor.
        </p>
      </LegalSection>

      <LegalSection id="direitos" number={10} title="Seus direitos">
        <p>Pela LGPD (art. 18), você pode pedir a qualquer momento:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>confirmação e acesso aos seus dados, com cópia completa;</li>
          <li>correção de dados incompletos ou errados;</li>
          <li>exclusão da conta e dos dados;</li>
          <li>portabilidade em formato aberto (JSON);</li>
          <li>informação sobre com quem compartilhamos;</li>
          <li>retirada do consentimento, sem prejuízo do que já foi feito antes.</li>
        </ul>
        <p>
          Com login, exportação, correção e exclusão ficam em{" "}
          <Link href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/" : "/conta"} className="font-medium text-[var(--accent-primary)] underline underline-offset-4">
            {process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "Minha Conta no aplicativo (baixe o Codit)" : "Minha Conta"}
          </Link>
          . Sem login, use o canal da seção 1. Você também pode reclamar à Autoridade Nacional
          de Proteção de Dados (ANPD).
        </p>
      </LegalSection>

      <LegalSection id="moderacao" number={11} title="Moderação e convivência">
        <p>
          Você pode bloquear contas, o que encerra amizade, mensagens diretas, chamadas e
          interações em projetos entre vocês, e denunciar pessoas, projetos ou mensagens que
          desrespeitem os Termos de Uso.
        </p>
      </LegalSection>

      <LegalSection id="mudancas" number={12} title="Mudanças nesta política">
        <p>
          Quando a política mudar de forma relevante, avisamos no aplicativo e pedimos seu
          aceite de novo. A versão em vigor aparece no topo desta página.
        </p>
      </LegalSection>

      <footer className="flex flex-wrap items-center gap-3 border-t border-[var(--border-subtle)] pt-6">
        <Link
          href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/" : "/conta"}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
        >
          {process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "Baixar o aplicativo para gerenciar meus dados" : "Gerenciar meus dados"}
        </Link>
        <Link
          href="/termos"
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-strong)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
        >
          Ler os Termos de Uso
        </Link>
      </footer>
    </main>
  );
}
