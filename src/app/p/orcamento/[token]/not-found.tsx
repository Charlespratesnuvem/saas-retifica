export default function NaoEncontrado() {
  return (
    <main className="mx-auto grid max-w-md gap-2 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">Orçamento não encontrado</h1>
      <p className="text-sm text-muted-foreground">
        O link pode estar incompleto ou o orçamento foi substituído por um novo. Fale com a retífica para receber o link
        atualizado.
      </p>
    </main>
  );
}
