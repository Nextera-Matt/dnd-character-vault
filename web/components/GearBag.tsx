"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { AutocompleteInput } from "@/components/AutocompleteInput";
import {
  gearCatalogFromEquipment,
  gearItemFromName,
  gearQuantity,
  gearShowsQuantity,
  groupGear,
  normalizeGearList,
  withGearQuantity,
  type GearCatalog,
  type GearCategory,
  type GearItem,
} from "@/lib/gear";

export function GearBag({
  gear,
  isOwner,
  onChange,
  onCatalog,
}: {
  gear: unknown;
  isOwner: boolean;
  onChange: (next: GearItem[]) => void;
  onCatalog?: (catalog: GearCatalog) => void;
}) {
  const [catalog, setCatalog] = useState<GearCatalog | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [closed, setClosed] = useState<Partial<Record<GearCategory, boolean>>>({});
  const onCatalogRef = useRef(onCatalog);
  onCatalogRef.current = onCatalog;

  useEffect(() => {
    let cancelled = false;
    fetch("/data/srd-equipment.json")
      .then((response) => {
        if (!response.ok) throw new Error(`equipment list responded ${response.status}`);
        return response.json() as Promise<unknown>;
      })
      .then((data) => {
        if (cancelled) return;
        const next = gearCatalogFromEquipment(data);
        setCatalog(next);
        onCatalogRef.current?.(next);
      })
      .catch((err: unknown) => {
        console.error("Could not load equipment names", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const items = normalizeGearList(gear);
  const groups = groupGear(items, query);
  const filtering = query.trim().length > 0;
  const showFilter = items.length >= 6 || filtering;

  function write(next: GearItem[]) {
    onChange(next);
  }

  function update(index: number, next: GearItem) {
    write(items.map((item, i) => (i === index ? next : item)));
  }

  function add(raw: string) {
    const created = gearItemFromName(raw, catalog);
    if (!created) return;
    write([...items, created]);
    setDraft("");
  }

  function onAdd(event: FormEvent) {
    event.preventDefault();
    add(draft);
  }

  if (items.length === 0) {
    return (
      <div>
        {isOwner ? <AddGear draft={draft} names={catalog?.names ?? []} onDraft={setDraft} onAdd={onAdd} onPick={add} /> : null}
        <p className="text-[var(--ink-dim)] italic m-0">
          {isOwner
            ? "Nothing in the bag yet. Add a weapon, armor, or something you are carrying — arrows, rations, a rope, a focus."
            : "Nothing in this bag yet."}
        </p>
      </div>
    );
  }

  const visible = filtering ? groups.filter((group) => group.rows.length > 0) : groups;
  const matched = visible.some((group) => group.rows.length > 0);

  return (
    <div>
      {isOwner ? <AddGear draft={draft} names={catalog?.names ?? []} onDraft={setDraft} onAdd={onAdd} onPick={add} /> : null}
      {showFilter ? (
        <input
          className="field-input mb-4"
          type="search"
          aria-label="Filter gear"
          placeholder="Filter by name"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      {matched ? (
        visible.map((group) => {
          const open = filtering || !closed[group.category];
          return (
            <section key={group.category} className="mb-4">
              <button
                type="button"
                className="btn w-full flex items-center justify-between gap-3 mb-1"
                aria-expanded={open}
                onClick={() => setClosed((prev) => ({ ...prev, [group.category]: open }))}
              >
                <span className="font-[family-name:var(--font-cinzel)] text-[0.72rem] tracking-[0.12em] uppercase">
                  {group.label}
                </span>
                <span className="font-[family-name:var(--font-mono)] text-xs text-[var(--ink-dim)]">
                  {group.rows.length} {open ? "▾" : "▸"}
                </span>
              </button>
              {open ? (
                group.rows.length ? (
                  group.rows.map(({ item, index }) => (
                    <GearRow
                      key={index}
                      item={item}
                      isOwner={isOwner}
                      catalog={catalog}
                      onChange={(next) => update(index, next)}
                      onRemove={() => write(items.filter((_, i) => i !== index))}
                    />
                  ))
                ) : (
                  <p className="text-sm text-[var(--ink-dim)] italic m-0 py-2">None carried.</p>
                )
              ) : null}
            </section>
          );
        })
      ) : (
        <p className="text-[var(--ink-dim)] italic">Nothing matches “{query.trim()}”.</p>
      )}
    </div>
  );
}

function AddGear({
  draft,
  names,
  onDraft,
  onAdd,
  onPick,
}: {
  draft: string;
  names: string[];
  onDraft: (value: string) => void;
  onAdd: (event: FormEvent) => void;
  onPick: (name: string) => void;
}) {
  return (
    <form className="flex flex-wrap items-center gap-2 mb-4" onSubmit={onAdd}>
      <AutocompleteInput
        value={draft}
        options={names}
        suggestWhenEmpty={false}
        clearOnPick
        placeholder="Add a weapon, armor, or other gear"
        aria-label="Add gear"
        className="ghost-input border-b border-dotted border-[var(--hairline)] w-full"
        onChange={onDraft}
        onPick={onPick}
        onSubmit={onPick}
      />
      <button type="submit" className="btn">
        Add
      </button>
    </form>
  );
}

function GearRow({
  item,
  isOwner,
  catalog,
  onChange,
  onRemove,
}: {
  item: GearItem;
  isOwner: boolean;
  catalog: GearCatalog | null;
  onChange: (next: GearItem) => void;
  onRemove: () => void;
}) {
  const canEquip = item.category === "weapon" || item.category === "armor";
  const showQty = gearShowsQuantity(item, catalog);
  const qty = gearQuantity(item);

  function setCategory(category: GearCategory) {
    const next: GearItem = { name: item.name, category };
    if (item.equipped && (category === "weapon" || category === "armor")) next.equipped = true;
    onChange(withGearQuantity(next, qty, catalog));
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 py-2 border-b border-dotted border-[var(--hairline)] ${item.equipped ? "bg-[color-mix(in_srgb,var(--gold)_8%,transparent)] px-2" : ""}`}>
      {canEquip ? (
        isOwner ? (
          <button
            type="button"
            className={`btn btn-compact ${item.equipped ? "btn-primary" : ""}`}
            aria-pressed={item.equipped === true}
            onClick={() => {
              const next: GearItem = { name: item.name, category: item.category };
              if (item.qty != null) next.qty = item.qty;
              if (!item.equipped) next.equipped = true;
              onChange(next);
            }}
          >
            {item.equipped ? "Equipped" : "Equip"}
          </button>
        ) : item.equipped ? (
          <span className="btn btn-compact btn-primary pointer-events-none">Equipped</span>
        ) : (
          <span className="text-[0.65rem] uppercase tracking-[0.08em] text-[var(--ink-dim)]">Carried</span>
        )
      ) : null}
      {isOwner ? (
        <NameField
          className="flex-1 min-w-[8rem] ghost-input"
          aria-label={`Name of ${item.name || "gear"}`}
          maxLength={120}
          value={item.name}
          onValue={(raw) => onChange({ ...item, name: raw.replace(/<[^>]*>/g, "").replace(/[\u0000-\u001F]/g, "") })}
        />
      ) : (
        <span className="flex-1 min-w-[8rem]">{item.name}</span>
      )}
      {showQty ? (
        isOwner ? (
          <span className="inline-flex items-center gap-1">
            <button
              type="button"
              className="btn btn-compact"
              aria-label={`Fewer ${item.name}`}
              disabled={qty <= 1}
              onClick={() => onChange(withGearQuantity(item, qty - 1, catalog))}
            >
              −
            </button>
            <span className="w-8 text-center font-[family-name:var(--font-mono)]" aria-label={`Quantity of ${item.name}`}>
              {qty}
            </span>
            <button
              type="button"
              className="btn btn-compact"
              aria-label={`More ${item.name}`}
              onClick={() => onChange(withGearQuantity(item, qty + 1, catalog))}
            >
              +
            </button>
          </span>
        ) : (
          <span className="font-[family-name:var(--font-mono)] text-sm text-[var(--ink-dim)]">× {qty}</span>
        )
      ) : null}
      {isOwner ? (
        <select
          className="bg-transparent border border-[var(--hairline)] text-[0.65rem] uppercase tracking-wide text-[var(--ink-dim)] rounded px-1 py-1"
          aria-label={`Group for ${item.name || "gear"}`}
          value={item.category}
          onChange={(event) => setCategory(event.target.value as GearCategory)}
        >
          <option value="weapon">Weapon</option>
          <option value="armor">Armor</option>
          <option value="gear">Other</option>
        </select>
      ) : null}
      {isOwner ? (
        <button type="button" className="btn btn-compact" aria-label={`Remove ${item.name || "gear"}`} onClick={onRemove}>
          ×
        </button>
      ) : null}
    </div>
  );
}

function NameField({
  value,
  onValue,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange"> & {
  value: string;
  onValue: (raw: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || focused.current) return;
    if (el.value !== value) el.value = value;
  }, [value]);

  return (
    <input
      {...rest}
      ref={ref}
      defaultValue={value}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={(event) => {
        focused.current = false;
        const next = valueRef.current;
        if (event.currentTarget.value !== next) event.currentTarget.value = next;
      }}
      onChange={(event) => onValue(event.target.value)}
    />
  );
}
