export type ReasoningEffortLevel = 'low' | 'medium' | 'high' | 'xhigh'

export const REASONING_EFFORT_OPTIONS: Array<{ value: ReasoningEffortLevel; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra High (xhigh)' },
]
