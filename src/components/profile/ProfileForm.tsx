"use client";

import { useState, type FormEvent } from "react";
import { CITY_CENTRES, type Diet } from "@/lib/policy";

const DIETS: Array<{ value: Diet; label: string }> = [
  { value: "veg", label: "Veg" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "jain", label: "Jain" },
  { value: "nonveg", label: "Non-veg" },
];

const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
] as const;

const CITIES = Object.keys(CITY_CENTRES);

interface InitialProfile {
  diet: Diet;
  allergens: string[];
  budget: number;
  city: string;
  address: string;
}

export function ProfileForm({ initial }: { initial: InitialProfile }) {
  const [diet, setDiet] = useState<Diet>(initial.diet);
  const [allergens, setAllergens] = useState<string[]>(initial.allergens);
  const [budget, setBudget] = useState(initial.budget);
  const [city, setCity] = useState(initial.city);
  const [address, setAddress] = useState(initial.address);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item],
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet,
          allergens,
          budget: Number(budget),
          city,
          address,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error?.message ?? "Could not update profile.");
        return;
      }
      setAllergens(json.data.allergens);
      setCity(json.data.city);
      setMessage("Profile saved.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {message && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="diet" className="mb-1 block text-sm font-medium text-zinc-700">
            Diet
          </label>
          <select
            id="diet"
            value={diet}
            onChange={(e) => setDiet(e.target.value as Diet)}
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
          >
            {DIETS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="city" className="mb-1 block text-sm font-medium text-zinc-700">
            City
          </label>
          <select
            id="city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium text-zinc-700">Allergens</span>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label
              key={a}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-200 px-3 py-1.5 text-sm"
            >
              <input
                type="checkbox"
                checked={allergens.includes(a)}
                onChange={() => toggleAllergen(a)}
              />
              {a.replace("_", " ")}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="budget" className="mb-1 block text-sm font-medium text-zinc-700">
          Budget (₹)
        </label>
        <input
          id="budget"
          type="number"
          min={1}
          required
          value={budget}
          onChange={(e) => setBudget(Number(e.target.value))}
          className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
        />
      </div>
      <div>
        <label htmlFor="address" className="mb-1 block text-sm font-medium text-zinc-700">
          Delivery address
        </label>
        <input
          id="address"
          type="text"
          required
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
        />
      </div>
      <button
        type="submit"
        disabled={saving}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
      >
        {saving ? "Saving..." : "Save profile"}
      </button>
    </form>
  );
}
