export const cn = (...classes) => classes.filter(Boolean).join(' ');

export function cleanResearchSteps(text) {
    if (!text || typeof text !== 'string') return text;
    const regex = /^(?:\*\s*\*|)\s*\[Step\s*\d+\]\s*(?:Initializing deep research interaction|Research agent is scanning sources and analyzing data)[\s\S]*?(?:\*(?:\n|$)|(?:\n|$))/gm;
    return text.replace(regex, '').trim();
}

export function buildChatHistory(messages) {
    return messages
        .filter(m => !m.isTemp && !m.isStreaming && m.role !== 'system')
        .map(m => ({
            role: m.role === 'ai' ? 'model' : 'user',
            parts: [{ text: m.text }]
        }));
}
