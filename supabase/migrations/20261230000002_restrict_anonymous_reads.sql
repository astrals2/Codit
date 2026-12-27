-- Quem não tem conta deixa de ler dados de pessoas pela API.
--
-- As telas de perfil e comunidade já exigem conta, mas a chave pública do site
-- permitia listar todos os perfis (cidade, LinkedIn, última visita, XP), os
-- portfólios profissionais, os emblemas por pessoa, o total de amigos e o mapa de
-- estudo. Estudantes podem ser menores de idade: a API passa a seguir a tela.
--
-- Continuam abertos: trilhas e lições publicadas, projeto público por link
-- (get_public_project), verificação de certificado e avisos do aplicativo.
--
-- Só retira privilégios; não muda dados nem políticas. Para desfazer:
--   GRANT SELECT ON public.public_profiles, public.profile_portfolios, public.user_badges TO anon;
--   GRANT EXECUTE ON FUNCTION public.get_profile_friend_count(UUID) TO anon;
--   GRANT EXECUTE ON FUNCTION public.get_study_heatmap(UUID, INTEGER, INTEGER) TO anon;

REVOKE SELECT ON public.public_profiles FROM anon;
REVOKE SELECT ON public.profile_portfolios FROM anon;
REVOKE SELECT ON public.user_badges FROM anon;

REVOKE EXECUTE ON FUNCTION public.get_profile_friend_count(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_profile_friend_count(UUID) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_study_heatmap(UUID, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_study_heatmap(UUID, INTEGER, INTEGER) TO authenticated, service_role;

-- Sem política de escrita para anon estas permissões já não serviam para nada.
REVOKE INSERT, UPDATE, DELETE ON
  public.lesson_discussions,
  public.lesson_discussion_votes,
  public.sandbox_project_versions,
  public.saved_messages,
  public.app_announcements
FROM anon;
