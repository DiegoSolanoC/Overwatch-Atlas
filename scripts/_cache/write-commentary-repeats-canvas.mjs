import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const j = JSON.parse(readFileSync(join(__dirname, 'commentary-repeats.json'), 'utf8'));

const rows = j.repeats.map((r, i) => ({
    n: i + 1,
    name: r.name,
    kind: r.kind,
    eventCount: r.eventCount,
    events: r.eventsJoined,
}));

const canvasPath = join(
    process.env.USERPROFILE || '',
    '.cursor/projects/c-Users-diego-OneDrive-Escritorio-Projects-Overwatch-Atlas/canvases/commentary-repeats.canvas.tsx',
);

const src = `import {
  Callout,
  Card,
  CardBody,
  CardHeader,
  Grid,
  H1,
  Pill,
  Row,
  Stack,
  Stat,
  Table,
  Text,
  TextInput,
  useMemo,
  useState,
} from 'cursor/canvas';

type RepeatRow = {
  n: number;
  name: string;
  kind: string;
  eventCount: number;
  events: string;
};

const REPORT = ${JSON.stringify(j.report)} as const;
const REPEATS: RepeatRow[] = ${JSON.stringify(rows)};

export default function CommentaryRepeatsCanvas() {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'dialogue' | 'chatter'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return REPEATS.filter((row) => {
      if (kindFilter !== 'all' && row.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.events.toLowerCase().includes(q)
      );
    });
  }, [query, kindFilter]);

  return (
    <Stack gap={20} style={{ padding: 20, maxWidth: 1200 }}>
      <Stack gap={6}>
        <H1>Repeated commentary</H1>
        <Text tone="secondary" size="small">
          Source: timeline-events.json commentary · same dialogue/chatter cited on 2+ distinct events
        </Text>
      </Stack>

      <Grid columns={4} gap={12}>
        <Stat value={String(REPORT.commentaryKeys)} label="Distinct commentaries used" />
        <Stat value={String(REPORT.usedOnce)} label="Used on 1 event" tone="success" />
        <Stat value={String(REPORT.repeatedKeys)} label="Repeated (2+ events)" tone="warning" />
        <Stat value={String(REPORT.maxEventReuse)} label="Max event reuse" />
      </Grid>

      <Callout tone="info">
        {REPORT.repeatedKeys} commentaries appear on more than one timeline event
        ({REPORT.repeatedDialogue} dialogue, {REPORT.repeatedChatter} chatter).
        Every repeat so far is exactly ×{REPORT.maxEventReuse} events
        ({REPORT.totalRepeatSlots} total commentary slots across those repeats).
      </Callout>

      <Card>
        <CardHeader trailing={<Text tone="secondary" size="small">{filtered.length} shown</Text>}>
          Repeats → events that use them
        </CardHeader>
        <CardBody>
          <Stack gap={12}>
            <TextInput
              value={query}
              onChange={setQuery}
              placeholder="Filter by commentary or event name…"
            />
            <Row gap={8} wrap>
              <Pill
                active={kindFilter === 'all'}
                onClick={() => setKindFilter('all')}
              >
                All {REPORT.repeatedKeys}
              </Pill>
              <Pill
                active={kindFilter === 'dialogue'}
                onClick={() => setKindFilter('dialogue')}
              >
                Dialogue {REPORT.repeatedDialogue}
              </Pill>
              <Pill
                active={kindFilter === 'chatter'}
                onClick={() => setKindFilter('chatter')}
              >
                Chatter {REPORT.repeatedChatter}
              </Pill>
            </Row>
            <Table
              stickyHeader
              striped
              headers={['#', 'Commentary', 'Kind', '×', 'Events using it']}
              rows={filtered.map((row) => [
                String(row.n),
                row.name,
                row.kind,
                String(row.eventCount),
                row.events,
              ])}
            />
          </Stack>
        </CardBody>
      </Card>
    </Stack>
  );
}
`;

writeFileSync(canvasPath, src);
console.log('Wrote', canvasPath, 'rows', rows.length);
