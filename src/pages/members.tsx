import { Loader2, Pencil, Plus, Search, Trash2, UserRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, formatDate, type Member } from "@/lib/api";

export default function MembersPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  const [editing, setEditing] = useState<Member | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<Member | null>(null);

  const load = useCallback(async (search: string) => {
    try {
      const { members: list } = await api.listMembers(search);
      setMembers(list);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossibile caricare gli associati.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => void load(query), 200);
    return () => clearTimeout(timeout);
  }, [query, load]);

  function openCreate() {
    setEditing(null);
    setName("");
    setShowForm(true);
  }

  function openRename(member: Member) {
    setEditing(member);
    setName(member.name);
    setShowForm(true);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      toast.error("Inserisci il nome dell'associato.");
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const { member } = await api.renameMember(editing.id, name);
        setMembers((current) => current.map((item) => (item.id === member.id ? member : item)));
        toast.success("Nome aggiornato.");
      } else {
        const { member } = await api.createMember(name);
        setMembers((current) => [...current, member].sort((a, b) => a.name.localeCompare(b.name, "it")));
        toast.success("Associato registrato.");
      }
      setShowForm(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Salvataggio non riuscito.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await api.deleteMember(deleting.id);
      setMembers((current) => current.filter((item) => item.id !== deleting.id));
      toast.success("Associato eliminato.");
      setDeleting(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Eliminazione non riuscita.");
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Associati</h1>
          <p className="text-sm text-muted-foreground">
            {loading ? "Caricamento…" : `${members.length} ${members.length === 1 ? "associato" : "associati"} registrati.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="w-56 pl-8"
              placeholder="Cerca per nome"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <Button onClick={openCreate}>
            <Plus className="size-4" /> Aggiungi
          </Button>
        </div>
      </div>

      <Card className="gap-0 py-0">
        <CardContent className="px-0">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Caricamento…
            </div>
          ) : members.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <div className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
                <UserRound className="size-5" />
              </div>
              <div>
                <p className="font-medium">{query ? "Nessun associato trovato" : "Nessun associato registrato"}</p>
                <p className="text-sm text-muted-foreground">
                  {query ? "Prova con un altro nome." : "Registra il primo associato per iniziare."}
                </p>
              </div>
              {!query && (
                <Button size="sm" onClick={openCreate}>
                  <Plus className="size-4" /> Aggiungi associato
                </Button>
              )}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Nome</TableHead>
                  <TableHead>Registrato il</TableHead>
                  <TableHead className="w-24 pr-6 text-right">Azioni</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="pl-6 font-medium">{member.name}</TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(member.createdAt)}</TableCell>
                    <TableCell className="pr-6 text-right">
                      <Button variant="ghost" size="icon" aria-label={`Rinomina ${member.name}`} onClick={() => openRename(member)}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Elimina ${member.name}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setDeleting(member)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Gli associati si possono registrare anche da ChatGPT o Claude collegati: vedi{" "}
        <span className="font-medium text-foreground">Connessioni AI</span>.
      </p>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent>
          <form onSubmit={save} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{editing ? "Rinomina associato" : "Nuovo associato"}</DialogTitle>
              <DialogDescription>
                {editing ? "Aggiorna il nome dell'associato." : "Per ora registriamo solo il nome."}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-2">
              <Label htmlFor="member-name">Nome</Label>
              <Input
                id="member-name"
                autoFocus
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nome e cognome"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
                Annulla
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />}
                {editing ? "Salva" : "Registra"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminare l'associato?</DialogTitle>
            <DialogDescription>
              {deleting ? `"${deleting.name}" verrà rimosso definitivamente.` : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Annulla
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              <Trash2 className="size-4" /> Elimina
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
