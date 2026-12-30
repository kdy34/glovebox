import { useState } from 'react';
import { formatCents, parseMoneyToCents } from '@/domain/money';
import { TextField, type TextFieldProps } from './TextField';

interface Props extends Omit<TextFieldProps, 'value' | 'onChangeText'> {
  cents: number | null;
  onChangeCents: (cents: number | null) => void;
  allowNegative?: boolean;
}

/**
 * Edits text freely and commits integer cents as the user types, so tapping Save without leaving
 * the field keeps the value (T127). Shows "$64.99" when not focused.
 */
export function MoneyField({ cents, onChangeCents, allowNegative, ...rest }: Props) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);

  const commit = (value: string) => {
    // "42." is an unfinished "42.10", not an invalid amount.
    const parsed = value.trim() === '' ? null : parseMoneyToCents(value.trim().replace(/\.$/, ''));
    onChangeCents(parsed !== null && !allowNegative ? Math.abs(parsed) : parsed);
  };

  return (
    <TextField
      keyboardType={allowNegative ? 'numbers-and-punctuation' : 'decimal-pad'}
      inputMode="decimal"
      value={focused ? text : (cents === null ? '' : formatCents(cents))}
      onFocus={() => { setText(cents === null ? '' : (cents / 100).toFixed(2)); setFocused(true); }}
      onChangeText={(v) => { setText(v); commit(v); }}
      onBlur={() => {
        setFocused(false);
        commit(text);
      }}
      placeholder="$0.00"
      {...rest}
    />
  );
}
