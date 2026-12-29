# Conversation context management

Chat history is application-managed. Before a chat request reaches the provider, the service verifies ownership through the message repository, loads a bounded recent window, excludes pending, failed, cancelled and empty messages, maps persisted `USER` and `ASSISTANT` roles to provider roles, and appends the current user message once.

The window is controlled by `CHAT_CONTEXT_MAX_MESSAGES` (20), `CHAT_CONTEXT_MAX_INPUT_TOKENS` (4000), and `CHAT_CONTEXT_TOKEN_SAFETY_MARGIN` (300). A conservative provider-independent estimator accounts for Unicode code points, framing and instructions. Old history is removed in complete recent-turn order. The current message and trusted instructions are preserved. If they cannot fit, the request fails before provider execution.

Messages containing the existing sensitive-content patterns are excluded from historical context. The current message is rejected by the normal chat input guardrail. This heuristic does not provide complete anonymization. Raw history, prompts and provider responses are not logged. Provider-managed conversation state, summaries, embeddings and retrieval are intentionally not used.
