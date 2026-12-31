import TaxCalculator from "../components/TaxCalculator";

export default function Page() {
  return (
    <>
      <main>
        <h1>税込計算</h1>
        <TaxCalculator />
      </main>
      <footer>
        <span>版：{process.env.APP_VERSION}</span>
      </footer>
    </>
  );
}
