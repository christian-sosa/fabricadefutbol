import { Input } from "@/components/ui/input";

export function GroupNameField({ label, disabled }: { label: string; disabled: boolean }) {
  return (
    <div className="min-w-0 flex-1">
      <label className="mb-1 block text-sm font-semibold text-slate-100" htmlFor="group-name">{label}</label>
      <Input
        aria-describedby="group-name-help"
        disabled={disabled}
        id="group-name"
        maxLength={80}
        minLength={3}
        name="name"
        placeholder="Ej. Los del jueves"
        required
      />
      <p className="mt-2 text-sm text-slate-300" id="group-name-help">
        De 3 a 80 caracteres. El nombre se muestra en el catálogo público.
      </p>
    </div>
  );
}
