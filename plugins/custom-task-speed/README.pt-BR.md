# Task Speeds & Pure-White Bubble

Meça a velocidade média de saída de tarefas (tok/s) no Codex e no Antigravity, acompanhe na bolha flutuante ou bandeja do Token Monitor o ícone branco da ferramenta ativa e o anel de uso de contexto em tempo real, e exiba os nomes de papel dos subagentes do Antigravity.

## Compatibilidade e instalação

- **Token Monitor**: `>=0.81.0` (testado manualmente no Token Monitor `0.100.0` em Linux x64).
- **Plataformas**: verificado em Linux x64; o código inclui caminhos padrão para macOS e Windows, ainda não verificados manualmente nessas plataformas.
- **Ferramentas**: lê dados locais do Codex (`~/.codex` ou `$CODEX_HOME`) e do Antigravity (`~/.gemini/antigravity` / `~/.gemini/antigravity-ide`) no mesmo computador. Não requer instalação separada de Node.js.

Em **Configurações → Plugins → Instalar de arquivo**, importe a pasta completa do plugin ou o arquivo `.tmplugin`, revise o aviso e ative-o.

## Visualizações e widgets

- **Task speeds** (`page`, `home`, sugerido em `page`): exibe a velocidade média de saída (`tokens de saída ÷ tempo de execução`, incluindo esperas de ferramentas e excluindo o tempo ocioso do usuário) para a tarefa atual, conversa atual ou todas as conversas, com filtro por modelo e ajuste de contraste escuro para menus `<select>` no Linux (restrito ao painel do plugin).
- **Active App Icon (White)** (`tray`): ícone branco que alterna automaticamente entre Codex e Antigravity conforme a atividade local mais recente.
- **Active Context Usage** (`tray`): indicador circular em tempo real com percentual e contagem compacta `usado/limite` da conversa principal ativa (muda para âmbar em `≥70%` e vermelho em `≥85%`, ignorando subagentes).
- **Codex Task Speed (White)**, **Antigravity Task Speed (White)** e **Codex + Antigravity Speed (White)** (`tray`): indicadores de velocidade em branco puro para a bandeja / bolha flutuante.
- **Antigravity Subagent Names** (`main.session.content`, `decorate`): exibe o nome de papel registrado para sessões de subagentes do Antigravity.

## Configurações

- **Auto-switch Floating Bubble layout** (padrão: desativado): quando ativado, o backend atualiza automaticamente o layout personalizado da bolha flutuante do Token Monitor para um layout compacto de 3 partes (**ícone da ferramenta ativa + cota · anel de contexto em tempo real · taxa de saída ao vivo**) acompanhando a ferramenta mais recentemente ativa (Antigravity ou Codex).

A interface suporta inglês, chinês tradicional e chinês simplificado; outros idiomas do aplicativo usam inglês.

## Dados e execução

Este plugin executa com as permissões do usuário local do sistema operacional e **não realiza requisições de rede**.

- **Leitura local somente leitura**: `session-usage-archive.sqlite` do Token Monitor, sessões e bancos SQLite do Codex (`~/.codex` ou `$CODEX_HOME`), e bancos de conversas/resumos e catálogo de modelos do Antigravity (`~/.gemini/antigravity`, `~/.gemini/antigravity-ide`, `~/.antigravity`).
- **Gravações locais**: grava apenas `active-client-state.json` no `dataDirectory` gerenciado do plugin e, somente quando **Auto-switch Floating Bubble layout** estiver ativado, atualiza `floatingBubbleContent` e `floatingBubbleCustomLayout` via API `app.updateSettings` do host.

## Licença e manutenção

Plugin comunitário mantido por Elexs126; **não é um produto oficial do OpenAI Codex nem do Google Antigravity**. Código e documentação originais usam a licença [MIT](LICENSE). Avisos de marcas de terceiros estão em [SOURCE-NOTICE.md](SOURCE-NOTICE.md).

[Histórico de alterações](CHANGELOG.pt-BR.md) · [Todos os plugins](../../README.pt-BR.md)
