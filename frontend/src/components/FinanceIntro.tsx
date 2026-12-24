import { ChartPie, Target, TrendingUp, Wallet } from 'lucide-react'
import growth from '../assets/growth.svg'

export function FinanceIntro() {
  return <aside className="reg-intro">
    <div className="reg-brand"><TrendingUp aria-hidden /> Finance Assistant</div>
    <div className="reg-story">
      <h2>Take control of<br /><em>your finances.</em></h2>
      <img src={growth} alt="" />
      <ul>
        <li><Wallet /> Track everyday spending</li>
        <li><ChartPie /> Understand your spending patterns</li>
        <li><Target /> Set goals and build savings</li>
      </ul>
    </div>
  </aside>
}
