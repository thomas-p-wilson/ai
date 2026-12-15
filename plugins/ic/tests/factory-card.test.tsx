import { expect, test } from 'claude-code/testing'

const CALL = 'toolu_factory'
const RUN = 'wf_abc123'

const spawn = (agentIndex: number, description: string, subagentType = 'general-purpose') => ({
  tool_use_id: CALL,
  prompt: 'placeholder',
  description,
  subagentType,
  provider: { plugin: 'engine', tier: 'core' as const },
  parentModel: 'claude-opus-5-5',
  background: true,
  fork: false,
  workflow: { runId: RUN, agentIndex },
})

const done = (agentId: string, reason: 'answer' | 'error' = 'answer') => ({
  answer: '',
  durationMs: 1,
  isAborted: false,
  turnId: `t-${agentId}`,
  agentId,
  reason,
})

const ROW = (surface: 'terminal' | 'desktop' | 'vscode' | 'mobile') => ({
  plugin: 'ic',
  surface,
  component: 'ToolUse' as const,
  requestId: CALL,
  props: {
    tool_use_id: CALL,
    tool: 'Workflow',
    input: { name: 'ic:factory-workflow', args: { tickets: [12, 34] } },
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
    output: { status: 'async_launched', taskId: 't1', runId: RUN, workflowName: 'factory-workflow' },
  },
})

test('the card shows each ticket at its stage, on every surface', async ($, on) => {
  let n = 0
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: `a${++n}` }))
  on('turn.complete', () => ({ text: '' }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>Workflow row</Text>
  })

  await $.agent.spawn(spawn(1, 'implement #12', 'ic:ticket-implementer')) // a1
  await $.agent.spawn(spawn(2, 'implement #34', 'ic:ticket-implementer')) // a2
  await $.turn.complete(done('a1'))
  await $.agent.spawn(spawn(3, 'correctness #12', 'ic:pr-reviewer')) // a3
  await $.turn.complete(done('a2', 'error'))

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount(ROW(surface))
    expect((await ui.find({ type: 'Text', text: /Workflow row/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /2 tickets · 3 agents · 1 running · 1 failed/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /#12 ●◉○○○ Review · correctness/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /#34 ●○○○○ Implement · implement · 1 failed/ }))).toBeDefined()
    await ui.unmount()
  }
})

test('the card lists every ticket in implementation order, unstarted ones all grey', async ($, on) => {
  let n = 0
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: `a${++n}` }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>Workflow row</Text>
  })
  const row = ROW('desktop')
  const planned = { ...row, props: { ...row.props, input: { name: 'ic:factory-workflow', args: { tickets: [56, 12, 34] } } } }

  // Before any agent: every ticket, all grey.
  const before = await $.ui.mount(planned)
  expect(await before.find({ type: 'Text', text: /3 tickets · 0 agents · starting/ })).toBeDefined()
  expect(await before.find({ type: 'Text', text: /waiting for the first agent/ })).toBeUndefined()
  await before.unmount()

  await $.agent.spawn(spawn(1, 'implement #12', 'ic:ticket-implementer'))

  const ui = await $.ui.mount(planned)
  const lines = (await ui.findAll({ type: 'Text', text: /^#\d+ / })).map(t => t.text)
  expect(lines).toEqual(['#56 ○○○○○', '#12 ◉○○○○ Implement · implement', '#34 ○○○○○'])
  expect(await ui.find({ type: 'Text', text: /3 tickets · 1 agents · 1 running/ })).toBeDefined()
  await ui.unmount()
})

test('the pane lists the tickets not started yet, from the Workflow call', async ($, on) => {
  let n = 0
  let callId = ''
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: `a${++n}` }))
  on('tool.call', (_, e) => ((callId = e.tool_use_id), { result: { status: 'async_launched', taskId: 't1', runId: RUN } }))

  await $.tool.call({ tool: 'Workflow', name: 'ic:factory-workflow', args: { tickets: [12, 34] } })
  await $.agent.spawn({ ...spawn(1, 'implement #12', 'ic:ticket-implementer'), tool_use_id: callId })

  const pane = await $.ui.mount({
    plugin: 'ic',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'factory-card',
    props: { title: 'Factory run', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
  })
  const lines = (await pane.findAll({ type: 'Text', text: /^#\d+ / })).map(t => t.text.trim())
  expect(lines).toEqual(['#12 ◉○○○○ Implement', '#34 ○○○○○'])
  await pane.unmount()
})

test('a merged ticket and an escalated one say so', async ($, on) => {
  let n = 0
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: `a${++n}` }))
  on('turn.complete', () => ({ text: '' }))

  await $.agent.spawn(spawn(1, 'verdict #12', 'ic:pr-verdict'))
  await $.agent.spawn(spawn(2, 'merge #12'))
  await $.agent.spawn(spawn(3, 'escalate #34'))
  for (const id of ['a1', 'a2', 'a3']) await $.turn.complete(done(id))

  const ui = await $.ui.mount(ROW('desktop'))
  expect((await ui.find({ type: 'Text', text: /#12 ●●●●● merged/ }))).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /#34 ●●●●● needs human/ }))).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /idle/ }))).toBeDefined()
  await ui.unmount()
})

test('Details opens the pane with every agent of the run', async ($, on) => {
  let n = 0
  let opened = ''
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: `a${++n}` }))
  on('ui.open', (_, e) => ((opened = e.id), { value: { isPlaced: true } }))

  await $.agent.spawn(spawn(1, 'implement #12', 'ic:ticket-implementer'))
  await $.agent.spawn(spawn(2, 'ci fix #12 (2)', 'ic:ticket-implementer'))
  await $.agent.spawn(spawn(3, 'resolve conflicts #12', 'ic:ticket-implementer'))

  const card = await $.ui.mount(ROW('terminal'))
  await card.press({ key: `open-${RUN}` })
  expect(opened).toBe('factory-card')
  await card.unmount()

  const pane = await $.ui.mount({
    plugin: 'ic',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'factory-card',
    props: { title: 'Factory run', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
  })
  expect((await pane.find({ type: 'Text', text: /Implement\s+implement/ }))).toBeDefined()
  expect((await pane.find({ type: 'Text', text: /Fix\s+ci fix \(2\)/ }))).toBeDefined()
  expect((await pane.find({ type: 'Text', text: /Fix\s+resolve conflicts/ }))).toBeDefined()
  await pane.unmount()
})

test('other Workflow calls keep their own row', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>plain row</Text>
  })
  const row = ROW('desktop')
  const ui = await $.ui.mount({ ...row, props: { ...row.props, tool_use_id: 'other', input: { name: 'review-changes' }, output: { status: 'async_launched', taskId: 't2', workflowName: 'review-changes' } } })
  expect((await ui.find({ type: 'Text', text: /plain row/ }))).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Factory/ })).toBeUndefined()
  await ui.unmount()
})
