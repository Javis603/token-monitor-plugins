# AI Clock Bridge

**AI Clock Bridge é um plugin em segundo plano do Token Monitor que exporta um pequeno estado local para um relógio da barra de tarefas do Windows.** Ele não substitui a barra de tarefas, cria janelas flutuantes, examina logs originais de Agentes nem faz solicitações de rede.

![Relógio da barra de tarefas com uma taxa estimada de IA](docs/images/taskbar-weighted.png)

O marcador `~` indica uma estimativa de saída baseada nos pedidos recentes e ponderada pela duração, não uma velocidade de streaming por token nem a taxa agregada de pedidos paralelos.

Compatível com Token Monitor **0.109.0** e Windows 10/11 x64. Importe o plugin, ative a execução em segundo plano e crie um mod local no Windhawk a partir de [`windhawk/taskbar-clock-ai-local.wh.cpp`](windhawk/taskbar-clock-ai-local.wh.cpp). O caminho usual do estado é `%APPDATA%\Token Monitor\plugin-data\ai-clock-bridge\ai-status.json`; use `AI ~%ai_tps%` no formato.

O plugin lê apenas os caches locais de usage e sessions; não grava prompts, respostas, chaves de API, títulos de sessão nem caminhos de arquivo. A fonte atual não fornece contagem de streaming por token ou um total paralelo normalizado, por isso o plugin não apresenta o valor como velocidade instantânea real.

O código original do plugin usa MIT; a fonte derivada do Windhawk usa GPL-3.0-only. Consulte [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

[Histórico](CHANGELOG.pt-BR.md) · [Todos os plugins](../../README.pt-BR.md)
