param([string]$TargetName, [int]$TargetPort, [int]$InterfaceIndex = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;
using System.Linq;
using System.Threading.Tasks;

public class SagaPhysicalRelay
{
    public static void Run(string host, int port, int selectedIndex)
    {
        var physical = NetworkInterface.GetAllNetworkInterfaces().First(adapter =>
            adapter.OperationalStatus == OperationalStatus.Up &&
            (adapter.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ||
             (selectedIndex != 0 && adapter.NetworkInterfaceType == NetworkInterfaceType.Ethernet)) &&
            (selectedIndex == 0 || adapter.GetIPProperties().GetIPv4Properties().Index == selectedIndex));
        var index = physical.GetIPProperties().GetIPv4Properties().Index;
        var address = Dns.GetHostAddresses(host).First(ip => ip.AddressFamily == AddressFamily.InterNetwork);
        using (var client = new TcpClient(AddressFamily.InterNetwork))
        {
            // IP_UNICAST_IF задаёт интерфейс только этому сокету. Таблица маршрутов Windows не меняется.
            client.Client.SetSocketOption(SocketOptionLevel.IP, (SocketOptionName)31, IPAddress.HostToNetworkOrder(index));
            if (!client.ConnectAsync(address, port).Wait(6500)) throw new IOException("Direct TCP timeout");
            Console.Error.WriteLine("Physical interface " + index + " -> " + host + ":" + port);
            using (var network = client.GetStream())
            {
                var send = Console.OpenStandardInput().CopyToAsync(network);
                var receive = network.CopyToAsync(Console.OpenStandardOutput());
                Task.WhenAny(send, receive).GetAwaiter().GetResult().GetAwaiter().GetResult();
            }
        }
    }
}
'@
[SagaPhysicalRelay]::Run($TargetName, $TargetPort, $InterfaceIndex)
