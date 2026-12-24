import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money, categoryColor } from './finance'
import type { CashFlowItem, SpendingCategory } from '../services/dashboard'

export function CashBars({ data }: { data: CashFlowItem[] }) {
  return <ResponsiveContainer width="100%" height={220}>
    <BarChart data={data.map(row => ({
      label: new Date(row.month + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      income: Number(row.income), expenses: Number(row.expenses), original: row,
    }))}>
      <CartesianGrid vertical={false} stroke="#e6ebf0" />
      <XAxis dataKey="label" />
      <YAxis width={70} tickFormatter={value => compact.format(value)} />
      <Tooltip formatter={(_, name, item) => money(name === 'Income' ? item.payload.original.income : item.payload.original.expenses)} />
      <Bar name="Income" dataKey="income" fill="#07835f" radius={[4,4,0,0]} />
      <Bar name="Expenses" dataKey="expenses" fill="#e27554" radius={[4,4,0,0]} />
    </BarChart>
  </ResponsiveContainer>
}

const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', style: 'currency', currency: 'INR' })

export function Donut({ data }: { data: SpendingCategory[] }) {
  return <PieChart width={150} height={150}>
    <Pie data={data.map((item, index) => ({
      name: item.category.name, amount: Number(item.amount), exact: item.amount, fill: categoryColor(item, index),
    }))} dataKey="amount" nameKey="name" innerRadius={55} outerRadius={72} />
    <Tooltip formatter={(_, __, item) => money(item.payload.exact)} />
  </PieChart>
}
