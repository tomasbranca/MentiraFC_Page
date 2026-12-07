const GameSkeleton = () => (
  <section className="border-t-2 border-violet-700 bg-linear-to-r from-neutral-900 via-neutral-800 to-neutral-900 px-4 py-12 sm:px-6 sm:py-8 lg:px-10">
    <p role="status" className="sr-only">Cargando partido</p>

    <div aria-hidden="true" className="mx-auto flex max-w-6xl items-center justify-between">
      <div className="size-24 shrink-0 rounded-full bg-white/5 md:size-32 xl:size-36" />
      <div className="flex w-[30%] flex-col items-center gap-3">
        <div className="h-3 w-4/5 max-w-24 rounded-full bg-white/10" />
        <div className="h-6 w-1/2 max-w-12 rounded-md bg-white/5" />
      </div>
      <div className="size-24 shrink-0 rounded-full bg-white/5 md:size-32 xl:size-36" />
    </div>
  </section>
);

export default GameSkeleton;
