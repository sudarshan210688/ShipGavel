import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { FileDrop, formatBytes } from '../src/components/ui/file-drop';
import { DataTable, type ColumnDef } from '../src/components/ui/data-table';
import { ConfirmDialog } from '../src/components/ui/confirm-dialog';
import { Button } from '../src/components/ui/button';
import { TooltipProvider } from '../src/components/ui/tooltip';

describe('FileDrop', () => {
  it('shows a visible Choose file button and the expected file when empty', () => {
    render(<FileDrop id="file-tests" label="Test results" accept={{ 'text/csv': ['.csv'] }} expect="tests.csv" onFile={() => {}} />);
    const choose = screen.getByRole('button', { name: 'Choose Test results file' });
    expect(choose).toBeVisible();
    expect(screen.getByText('Drop tests.csv here')).toBeInTheDocument();
    // the label points at the (hidden) file input, which keeps its id
    const input = screen.getByLabelText('Test results') as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.id).toBe('file-tests');
  });

  it('passes a picked file to onFile', async () => {
    const onFile = vi.fn();
    render(<FileDrop id="file-req" label="Requirements" accept={{ 'text/csv': ['.csv'] }} expect="requirements.csv" onFile={onFile} />);
    const file = new File(['req_id,module,title,priority\n'], 'requirements.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('Requirements'), { target: { files: [file] } });
    await waitFor(() => expect(onFile).toHaveBeenCalledTimes(1));
    expect(onFile.mock.calls[0][0].name).toBe('requirements.csv');
  });

  it('shows name, size and result of a picked file, with Replace and Remove', () => {
    const onRemove = vi.fn();
    render(
      <FileDrop
        id="file-def"
        label="Defects"
        accept={{ 'text/csv': ['.csv'] }}
        expect="defects.csv"
        file={{ name: 'defects.csv', size: 2048, detail: '10 rows' }}
        status={{ tone: 'error', text: '2 error(s)' }}
        onFile={() => {}}
        onRemove={onRemove}
      />,
    );
    expect(screen.getByText('defects.csv')).toBeInTheDocument();
    expect(screen.getByText('2.0 KB · 10 rows')).toBeInTheDocument();
    expect(screen.getByText('2 error(s)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace Defects file' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Defects file' }));
    expect(onRemove).toHaveBeenCalled();
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(485 * 1024 ** 2)).toBe('485.0 MB');
    expect(formatBytes(2.01 * 1024 ** 3)).toBe('2.01 GB');
  });
});

interface Row {
  id: string;
  priority: string;
}
const COLS: ColumnDef<Row>[] = [
  { accessorKey: 'id', header: 'Requirement' },
  { accessorKey: 'priority', header: 'Priority' },
];
const DATA: Row[] = [
  { id: 'REQ-301', priority: 'P2' },
  { id: 'REQ-104', priority: 'P1' },
  { id: 'REQ-202', priority: 'P1' },
];
const ids = () =>
  within(screen.getByRole('table', { name: 'Cases' }))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent);

describe('DataTable', () => {
  it('sorts by a column header (button) and sets aria-sort', () => {
    render(<DataTable label="Cases" columns={COLS} data={DATA} />);
    expect(ids()).toEqual(['REQ-301', 'REQ-104', 'REQ-202']);
    const header = screen.getByRole('button', { name: /Requirement/ });
    fireEvent.click(header);
    expect(ids()).toEqual(['REQ-104', 'REQ-202', 'REQ-301']);
    expect(screen.getByRole('columnheader', { name: /Requirement/ })).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(header);
    expect(ids()).toEqual(['REQ-301', 'REQ-202', 'REQ-104']);
    expect(screen.getByRole('columnheader', { name: /Requirement/ })).toHaveAttribute('aria-sort', 'descending');
  });

  it('filters rows and shows an empty state', () => {
    render(<DataTable label="Cases" columns={COLS} data={DATA} filterPlaceholder="Filter" empty="Nothing open." />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Cases' }), { target: { value: 'P1' } });
    expect(ids()).toEqual(['REQ-104', 'REQ-202']);
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3 shown');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Cases' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No rows match the filter.')).toBeInTheDocument();
  });

  it('shows the empty text when there is no data', () => {
    render(<DataTable label="Cases" columns={COLS} data={[]} empty="Nothing open." />);
    expect(screen.getByText('Nothing open.')).toBeInTheDocument();
  });
});

function DialogHarness({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Clear saved answers</button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Clear saved answers?" description="12 answers will be removed." confirmLabel="Clear answers" destructive onConfirm={onConfirm} />
    </>
  );
}

describe('ConfirmDialog', () => {
  it('opens as an alertdialog with focus inside; Escape cancels', async () => {
    const onConfirm = vi.fn();
    render(<DialogHarness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved answers' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Clear saved answers?' });
    expect(dialog).toHaveTextContent('12 answers will be removed.');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('confirm runs onConfirm and closes', async () => {
    const onConfirm = vi.fn();
    render(<DialogHarness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved answers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Clear answers' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});

describe('Button', () => {
  it('a disabled button with a reason stays focusable, says why, and ignores clicks', () => {
    const onClick = vi.fn();
    render(
      <TooltipProvider>
        <Button disabled disabledReason="Load the models first" onClick={onClick}>
          Write narrative
        </Button>
      </TooltipProvider>,
    );
    const b = screen.getByRole('button', { name: 'Write narrative' });
    expect(b).toHaveAttribute('aria-disabled', 'true');
    expect(b).not.toBeDisabled();
    expect(b).toHaveAccessibleDescription('Load the models first');
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });
});
