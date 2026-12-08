import React from "react";

export const formatVndDigits = (val: string | number | null | undefined): string => {
  if (val === null || val === undefined || val === "") return "";
  const str = String(val).trim();
  if (!str) return "";
  // Handle numeric strings that may have trailing ".00" from backend decimals
  const integerPart = str.includes(".") && /^\d+\.\d+$/.test(str) ? str.split(".")[0] : str;
  const digits = integerPart.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
};

interface CurrencyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  value: string | number | null | undefined;
  onValueChange: (rawDigits: string) => void;
  formatCurrency?: boolean;
}

export const CurrencyInput: React.FC<CurrencyInputProps> = ({
  value,
  onValueChange,
  formatCurrency = true,
  ...rest
}) => {
  const displayValue = formatCurrency
    ? formatVndDigits(value)
    : value === null || value === undefined
      ? ""
      : String(value);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!formatCurrency) {
      onValueChange(raw.replace(/[^\d.]/g, ""));
      return;
    }
    const digits = raw.replace(/\D/g, "");
    onValueChange(digits);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={displayValue}
      onChange={handleChange}
    />
  );
};
