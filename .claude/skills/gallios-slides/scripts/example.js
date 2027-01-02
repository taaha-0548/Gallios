// Builds Gallios-Template.pptx: one slide per layout and part, with placeholder text. Copy a slide's code to start a new one.
const path = require('path'), d = require('./gallios')({ title: 'Gallios presentation template', sections: ['Context', 'Method', 'Results', 'Next'] });
const out = path.resolve(process.argv[2] || 'Gallios-Template.pptx');
let s;

s = d.slide('COVER', 'Context', 'Your talk title, in two or three lines', { lead: 'One line on what the talk is about', by: 'Team: first name, second name\nSupervisor: name', notes: 'Replace every line on this slide.' });
d.panel(s, 6.55, 1.72, 6.0, 3.57, 'Picture area'); d.text(s, 'Put a product screenshot here', 6.55, 3.3, 6.0, 0.4, { align: 'center', color: d.colors.muted });
d.stat(s, 7.0, 4.75, 3.5, '000,000', 'the one number people should remember', 'db');

s = d.slide('WIDE', 'Context', 'Statement: one message, stated large', { notes: 'Use once or twice in a deck, for the problem or the main finding.' });
d.statement(s, 'State the problem plainly and highlight *the key words*.\nThen ask the question *your work answers*?');
[['users', 'Who is affected'], ['eyeoff', 'What is missing'], ['scale', 'What must change']].forEach((r, i) => d.infoCard(s, 0.75 + i * 4.0, 4.85, 3.7, 1.75, r[1], 'One or two short lines of support.', { icon: r[0] }));

s = d.slide('SPLIT_L', 'Context', 'Cards: four points of equal weight', { lead: 'Only the first card is indigo. It marks the point you will return to.', notes: 'Number the cards only when the order matters.' });
['First point', 'Second point', 'Third point', 'Fourth point'].forEach((t, i) => d.infoCard(s, 5.75 + (i % 2) * 3.5, 1.45 + Math.floor(i / 2) * 2.55, 3.2, 2.1, t, 'Explain it in one sentence that fits on three lines.', { hot: i === 0, tile: i + 1 }));

s = d.slide('WIDE', 'Method', 'Process: steps from left to right', { source: 'Say what the picture leaves out.' });
d.steps(s, [['Collect', 'What goes in', 'collect'], ['Check', 'What can stop it', 'quality'], ['Score', 'What the model does', 'brain'], ['Explain', 'What comes out', 'chat']], 2.5, 1.9, 2);
d.caption(s, 'Supporting detail', 0.75, 4.9, 6); d.text(s, 'Use the space below for one short note. Leave it empty if there is nothing to add.', 0.75, 5.25, 8, 0.7, { color: d.colors.muted });

s = d.slide('SPLIT_L', 'Results', 'Chart: say the finding in the title', { lead: 'Explain the gap in one or two sentences. Say if it is small or not significant.', source: 'Example values, not real results. Name the data, the split and the metric here.' });
d.caption(s, 'Metric name (say what guessing would score)', 5.55, 1.3, 6.5);
d.barChart(s, ['Group A', 'Group B', 'Group C'], [{ name: 'Baseline', values: [0.5, 0.45, 0.55] }, { name: 'Method 1', values: [0.56, 0.52, 0.6] }, { name: 'Method 2', values: [0.62, 0.58, 0.66] }, { name: 'Ours', values: [0.7, 0.64, 0.73] }], { x: 5.4, y: 1.6, w: 7.05, h: 5.1, valAxisMinVal: 0, valAxisMaxVal: 1, altText: 'Example bar chart comparing four methods in three groups' });

s = d.slide('SPLIT_R', 'Results', 'Picture on the left, words on the right', { lead: 'The mirror of the other split layout. Alternate the two so the deck has rhythm.', source: 'Example values, not real results.' });
d.caption(s, 'One measure, one colour', 0.75, 1.3, 6);
d.barChart(s, ['First', 'Second', 'Third', 'Fourth'], [{ name: 'Example', values: [40, 30, 20, 10] }], { x: 0.65, y: 1.6, w: 7.1, h: 5.0, valAxisMinVal: 0, dataLabelFormatCode: '0', altText: 'Example bar chart with one series' });
d.stat(s, 8.2, 5.0, 3.1, '00%', 'what this number means');

s = d.slide('WIDE', 'Results', 'Table: exact numbers people will ask about', { source: 'Right-align numbers. Tint at most one row.' });
d.table(s, [['Item', 'Description', 'Count', 'Share'], ['First', 'Short description', '1,000', '40%'], ['Second', 'The row to look at', '900', '36%'], ['Third', 'Short description', '600', '24%']], { y: 2.1, colW: [2.6, 5.1, 2.0, 2.0], rowH: 0.5, numeric: [2, 3], stress: 2 });
d.caption(s, 'Link to the source', 0.75, 4.5, 6); d.link(s, 'https://github.com/taaha-0548/Gallios', 0.75, 4.8, 8);

s = d.slide('CLOSE', 'Next', 'Questions', { lead: 'Thank you. Repeat the points you want remembered.' });
['First takeaway', 'Second takeaway', 'Third takeaway'].forEach((t, i) => d.infoCard(s, 5.9, 1.35 + i * 1.65, 6.3, 1.3, t, 'One line of evidence.', { hot: i === 0, tile: i + 1 }));

d.save(out).then(f => console.log('wrote', f)).catch(e => { console.error(e); process.exit(1); });
