'use client';

import { useState } from 'react';
import { type Invoice, type InvoiceStatus } from '@/lib/types';
import { generateId } from '@/lib/utils';
import { useToast } from '@/contexts/ToastContext';
import Button from '@/components/ui/Button';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import FormErrorAlert from '@/components/forms/FormErrorAlert';
import { useFormLeads } from '@/components/forms/useFormLeads';
import { useFormSubmission } from '@/components/forms/useFormSubmission';
import { Receipt, FileText } from 'lucide-react';

interface InvoiceFormProps {
  onSubmit: (invoice: Invoice) => void | Promise<void>;
  onClose: () => void;
  nextInvoiceNumber?: string;
  invoiceToEdit?: Invoice;
}

function InvoiceFormContent({
  onSubmit,
  onClose,
  nextInvoiceNumber = 'INV-2026-001',
  invoiceToEdit,
}: InvoiceFormProps) {
  const { showToast } = useToast();
  const { isSubmitting, isError, errorMessage, clearError, runSubmit } =
    useFormSubmission('invoice', showToast);
  const { leads, isLoadingLeads, leadsError, retryLoadLeads } = useFormLeads();

  const invoiceNumber = invoiceToEdit ? invoiceToEdit.invoiceNumber : nextInvoiceNumber;

  const [leadId, setLeadId] = useState(invoiceToEdit?.leadId || '');
  const [service, setService] = useState(invoiceToEdit?.service || '');
  const [amount, setAmount] = useState(invoiceToEdit ? String(invoiceToEdit.amount) : '');
  const [dueDate, setDueDate] = useState(invoiceToEdit?.dueDate || '');
  const [status, setStatus] = useState<InvoiceStatus>(invoiceToEdit?.status || 'unpaid');
  const [notes, setNotes] = useState(invoiceToEdit?.notes || '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const leadOptions = leads.map((lead) => ({
    value: lead.id,
    label: lead.name,
  }));

  if (
    invoiceToEdit?.leadId &&
    !leads.some((lead) => lead.id === invoiceToEdit.leadId)
  ) {
    leadOptions.unshift({
      value: invoiceToEdit.leadId,
      label: invoiceToEdit.leadName || 'Selected Client',
    });
  }

  const statusOptions = [
    { value: 'paid', label: 'Paid' },
    { value: 'unpaid', label: 'Unpaid' },
    { value: 'overdue', label: 'Overdue' },
  ];

  function validate(): boolean {
    const newErrors: Record<string, string> = {};
    if (!leadId) newErrors.leadId = 'Please select a client';
    const numericAmount = Number(amount);
    if (!amount || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      newErrors.amount = 'Please enter a valid amount';
    }
    if (!dueDate) newErrors.dueDate = 'Please select a due date';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;
    clearError();
    if (!validate()) return;

    const selectedLead = leads.find((l) => l.id === leadId);
    const invoice: Invoice = {
      id: invoiceToEdit ? invoiceToEdit.id : `inv-${generateId()}`,
      invoiceNumber,
      leadId,
      leadName: selectedLead?.name || invoiceToEdit?.leadName || '',
      leadPhone: selectedLead?.phone || invoiceToEdit?.leadPhone || '',
      service: service || selectedLead?.serviceInterested || '',
      amount: Number(amount),
      status: invoiceToEdit ? status : 'unpaid',
      dueDate,
      notes: notes || undefined,
      createdAt: invoiceToEdit ? invoiceToEdit.createdAt : new Date().toISOString(),
    };

    await runSubmit(() => onSubmit(invoice));
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Auto-generated Invoice Number */}
      <div className="rounded-lg bg-indigo-50 border border-indigo-100 px-4 py-3 flex items-center gap-3">
        <Receipt className="h-5 w-5 text-indigo-600 shrink-0" />
        <div>
          <p className="text-xs font-medium text-indigo-600">Invoice Number</p>
          <p className="text-sm font-bold text-indigo-900">{invoiceNumber}</p>
        </div>
      </div>

      {leadsError && (
        <FormErrorAlert
          message={leadsError}
          onRetry={() => void retryLoadLeads()}
          retryDisabled={isLoadingLeads}
        />
      )}

      <Select
        label="Client"
        options={[
          { value: '', label: isLoadingLeads ? 'Loading clients...' : 'Select a client...' },
          ...leadOptions,
        ]}
        value={leadId}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
          clearError();
          setLeadId(e.target.value);
          if (errors.leadId) setErrors((prev) => ({ ...prev, leadId: '' }));
        }}
        error={errors.leadId}
      />

      {invoiceToEdit && (
        <Select
          label="Status"
          options={statusOptions}
          value={status}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
            clearError();
            setStatus(e.target.value as InvoiceStatus);
          }}
        />
      )}

      <div className="relative">
        <Input
          label="Service"
          id="service"
          placeholder="e.g., JEE Coaching - Full Course"
          value={service}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            clearError();
            setService(e.target.value);
          }}
        />
        <FileText className="absolute right-3 top-9 h-4 w-4 text-slate-400 pointer-events-none" />
      </div>

      <div className="relative">
        <Input
          label="Amount"
          id="amount"
          type="number"
          placeholder="0"
          value={amount}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            clearError();
            setAmount(e.target.value);
            if (errors.amount) setErrors((prev) => ({ ...prev, amount: '' }));
          }}
          error={errors.amount}
          className="pl-8"
        />
        <span className="absolute left-3 top-9 text-sm font-medium text-slate-500">₹</span>
      </div>

      <Input
        label="Due Date"
        id="dueDate"
        type="date"
        value={dueDate}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          clearError();
          setDueDate(e.target.value);
          if (errors.dueDate) setErrors((prev) => ({ ...prev, dueDate: '' }));
        }}
        error={errors.dueDate}
      />

      <div>
        <label htmlFor="invoice-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
          Notes
        </label>
        <textarea
          id="invoice-notes"
          rows={3}
          className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all resize-none"
          placeholder="Payment terms, special instructions..."
          value={notes}
          onChange={(e) => {
            clearError();
            setNotes(e.target.value);
          }}
        />
      </div>

      {isError && errorMessage && <FormErrorAlert message={errorMessage} />}

      <div className="flex items-center justify-end gap-3 pt-2">
        <Button variant="ghost" type="button" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" isLoading={isSubmitting} disabled={isSubmitting}>
          {!isSubmitting && <Receipt className="h-4 w-4 mr-1.5" />}
          {isSubmitting
            ? invoiceToEdit
              ? 'Saving...'
              : 'Creating...'
            : invoiceToEdit
              ? 'Save Changes'
              : 'Create Invoice'}
        </Button>
      </div>
    </form>
  );
}

export default function InvoiceForm(props: InvoiceFormProps) {
  return (
    <ErrorBoundary
      title="Unable to display invoice form"
      description="Something went wrong while rendering the invoice form. Please try again."
      onClose={props.onClose}
    >
      <InvoiceFormContent {...props} />
    </ErrorBoundary>
  );
}
