import { ArrowUpRight, ChartNoAxesCombined, ChartPie, PiggyBank, Radar, Sparkles, Target, Wallet } from 'lucide-react'

const questions = [
  [ChartPie, 'Build a budget', 'What are practical steps for creating a monthly budget?'],
  [PiggyBank, 'Grow savings', 'How can I build an emergency fund over time?'],
  [Wallet, 'Budget Planning', 'How can I plan my next monthly budget?'],
  [Target, 'Set a goal', 'How do I make a realistic savings goal?'],
  [ChartNoAxesCombined, 'Understand interest', 'What is the difference between simple and compound interest?'],
  [Radar, 'Plan for expenses', 'How can I prepare for irregular expenses?'],
] as const

export function SuggestedQuestions({ choose }: { choose: (text: string) => void }) {
  return <div className="chat-suggestions chat:grid chat:gap-3">
    {questions.map(([Icon, title, text]) => <button key={title} onClick={() => choose(text)}>
      <span className="chat:flex chat:items-center chat:justify-between"><i><Icon /></i><ArrowUpRight /></span>
      <strong>{title}</strong><span>{text}</span>
    </button>)}
  </div>
}

export function ChatWelcome({ choose, financialAccess = true }: { choose: (text: string) => void; financialAccess?: boolean }) {
  return <section className="chat-welcome">
    <div className="chat-mark"><Sparkles aria-hidden size={30} /></div>
    <h2>How can I help with your finances?</h2>
    <p>{financialAccess ? 'Ask questions about your expenses, income, budgets, savings and financial goals.' : 'Explore general questions about budgeting and savings. Account-specific financial access is unavailable.'}</p>
    <SuggestedQuestions choose={choose} />
  </section>
}
