import '../styles/globals.css';
import { Header } from '../components/header';
import { Footer } from '../components/footer';

export const metadata = {
    title: {
        template: '%s | Event Contract Dashboard',
        default: 'Event Contract Arbitrage Dashboard'
    },
    description: 'Cross-exchange event contract arbitrage dashboard with spread analysis, liquidity metrics, and risk assessment for Polymarket and Kalshi.',
};

export default function RootLayout({ children }) {
    return (
        <html lang="en">
            <head>
                <link rel="icon" href="/favicon.svg" sizes="any" />
            </head>
            <body className="antialiased text-white bg-slate-950">
                <div className="flex flex-col min-h-screen px-4 sm:px-6 lg:px-8">
                    <div className="flex flex-col w-full max-w-7xl mx-auto grow">
                        <Header />
                        <main className="grow pb-8">{children}</main>
                        <Footer />
                    </div>
                </div>
            </body>
        </html>
    );
}
